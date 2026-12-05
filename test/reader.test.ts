/**
 * The conversation reader against the live stream: a session folded from its
 * live events and the same session read back from its file draw the same
 * transcript.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Numbered, SessionEvent } from '../src/core/events'
import { readConversation } from '../src/core/reader'
import { emptyTranscript, fold, type Item, type Transcript } from '../src/renderer/src/transcript'
import { mokaEnv, next, type MokaEnv } from './moka-env'

let env: MokaEnv

beforeEach(async () => {
  env = await mokaEnv()
})

afterEach(async () => {
  await env.dispose()
})

function folded(events: SessionEvent[]): Transcript {
  const transcript = emptyTranscript()
  events.forEach((event, index) => fold(transcript, { seq: index + 1, at: 0, event } as Numbered))
  return transcript
}

/** What is drawn, without what only live has (times, streamed output, drafts) or nobody sees. */
function drawn(items: Item[]): unknown[] {
  return items.map((item) => {
    if (item.kind !== 'assistant') return { ...item, seq: undefined }
    return {
      kind: 'assistant',
      // An ask call is drawn by its questions, not as a part of its own.
      parts: item.parts.filter((part) => !(part.kind === 'tool' && part.name === 'ask')).map((part) => {
        if (part.kind === 'thinking') return { kind: 'thinking', text: part.text }
        if (part.kind === 'tool') return { ...part, auto: undefined }
        return part
      }),
    }
  })
}

describe('the conversation reader', () => {
  it('draws a past session as it was drawn live', async () => {
    env.model.script(
      [{ reasoning: 'Let me check.' }, { text: 'Looking.' }, { tool: 'bash', args: { command: 'echo hi; exit 3' }, id: 'c1' }],
      [{ tool: 'bash', args: { command: 'rm -rf /' }, id: 'c2' }],
      [{ tool: 'ask', args: { question: 'Which?', options: ['a', 'b'] }, id: 'q1' }, { tool: 'ask', args: { question: 'Why?' }, id: 'q2' }],
      [{ text: '## Done\n\nAll **good**.' }],
      [{ text: 'second turn' }],
    )
    const file = join(env.root, 'conversation.json')
    const session = env.session({ save: file, settings: { role: 'asker' } })
    await session.start()
    await session.prompt('Check things')
    await session.approve((await next(session, 'PermissionRequest')).id)
    const denied = await next(session, 'PermissionRequest', (await next(session, 'ToolResult')).seq)
    await session.deny(denied.id, 'never')
    await next(session, 'Questions')
    await session.answer({ q1: { choices: ['b'], text: '' }, q2: { choices: [], text: 'because' } })
    const first = await next(session, 'TurnEnded')
    await session.prompt('Again')
    await next(session, 'TurnEnded', first.seq)
    await session.close()

    const live = session.since().map(({ event }) => event)
    const read = readConversation(readFileSync(file, 'utf8'))
    expect(drawn(folded(read).items)).toEqual(drawn(folded(live).items))
    // One reply per model request, live too: four in the first turn.
    expect(folded(read).items.map((item) => item.kind)).toEqual([
      'user', 'assistant', 'assistant', 'assistant', 'assistant', 'user', 'assistant',
    ])
  })

  it('refuses what is not a conversation', () => {
    expect(() => readConversation('{"role": "x"}')).toThrow('no history')
    expect(() => readConversation('not json')).toThrow()
  })

  it('skips entries it does not know', () => {
    const events = readConversation(
      JSON.stringify({ history: [{ role: 'user', content: 'hi' }, 42, { role: 'weird' }, { role: 'assistant', content: 'yo' }] }),
    )
    expect(events.map((event) => event.type)).toEqual(['User', 'Start', 'Token', 'TurnEnded', 'ContextEstimate'])
  })

  it('estimates the context as moka does: characters / 3, from the last compaction', () => {
    const history = [
      { role: 'user', content: 'x'.repeat(300) },
      { role: 'assistant', content: '[COMPACTION_SUMMARY]\n\n' + 'y'.repeat(70) },
      { role: 'user', content: 'z'.repeat(30) },
      { role: 'assistant', content: '', tool_calls: [{ id: 'c', function: { name: 'bash', arguments: '{}' } }] },
    ]
    const tokens = Math.floor(
      ('[COMPACTION_SUMMARY]\n\n'.length + 70 + 30 + JSON.stringify(history[3]!.tool_calls).length) / 3,
    )
    expect(readConversation(JSON.stringify({ history })).at(-1)).toEqual({ v: 1, type: 'ContextEstimate', tokens })
  })
})
