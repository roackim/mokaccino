/**
 * `moka replay` against the live stream: a session folded from its live
 * events and the same session replayed from its file draw the same
 * transcript.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Numbered, SessionEvent } from '../src/shared'
import { replayEvents } from '../src/core/replay'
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
        // When it started is the live run's only: a replay has no ToolStarted.
        if (part.kind === 'tool') return { ...part, auto: undefined, started: undefined }
        return part
      }),
    }
  })
}

describe('a replayed conversation', () => {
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
    const read = (await env.moka.replay(file))!
    expect(drawn(folded(read).items)).toEqual(drawn(folded(live).items))
    // One reply per model request, live too: four in the first turn.
    expect(folded(read).items.map((item) => item.kind)).toEqual([
      'user', 'assistant', 'assistant', 'assistant', 'assistant', 'user', 'assistant',
    ])
  })

  it('is none without a file, and refused when the file is not a conversation', async () => {
    expect(await env.moka.replay(join(env.root, 'none.json'))).toBeUndefined()
    const file = join(env.root, 'odd.json')
    writeFileSync(file, '{"role": "x"}')
    await expect(env.moka.replay(file)).rejects.toThrow()
  })

  it("ends with moka's estimate, which counts the images", async () => {
    const file = join(env.root, 'images.json')
    const history = [{ id: 'u1', role: 'user', content: 'see', images: [{ n: 1, name: 'p.png', mime: 'image/png', width: 280, height: 280 }] }]
    writeFileSync(file, JSON.stringify({ history }))
    const events = (await env.moka.replay(file))!
    expect(events.map((event) => event.type)).toEqual(['User', 'Start', 'TurnEnded', 'ContextEstimate'])
    const estimate = events.at(-1)
    expect(estimate?.type === 'ContextEstimate' && estimate.tokens).toBeGreaterThan(1)
  })
})

describe('replayEvents', () => {
  it("makes a user message mokaccino's own, and reads an unknown outcome as unknown", () => {
    const lines = [
      { v: 1, type: 'UserMessage', message_id: 'u1', text: 'hi', images: [{ n: 1, name: 'a.png', mime: 'image/png', data: 'QUJD' }, { n: 2, name: 'b.png', mime: 'image/png', data: null }] },
      { v: 1, type: 'ToolResult', id: 'c', name: 'bash', outcome: 'exploded', output: '', answer: null, rule: '', message: '' },
    ]
    const events = replayEvents(lines.map((line) => JSON.stringify(line)).join('\n') + '\nnot json\n')
    expect(events[0]).toEqual({
      v: 1,
      type: 'User',
      text: 'hi',
      images: [
        { n: 1, name: 'a.png', url: 'data:image/png;base64,QUJD' },
        { n: 2, name: 'b.png', url: '' },
      ],
    })
    expect(events[1]?.type === 'ToolResult' && events[1].outcome).toBe('unknown')
    expect(events).toHaveLength(2)
  })
})
