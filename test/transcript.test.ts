/** The transcript folded from events: live and replayed alike. */
import { describe, expect, it } from 'vitest'
import type { Numbered, SessionEvent } from '../src/shared'
import { emptyTranscript, fold, runningShells, shells, thoughtFor, waiting, type Transcript } from '../src/renderer/src/transcript'
import { ago, short } from '../src/renderer/src/format'
import { callSummary, resultStatus, streams } from '../src/renderer/src/tools'

type Without<E> = E extends unknown ? Omit<E, 'v'> : never

/** Folds events numbered from 1, one second apart. */
function transcriptOf(...events: Without<SessionEvent>[]): Transcript {
  const transcript = emptyTranscript()
  events.forEach((event, index) =>
    fold(transcript, { seq: index + 1, at: index * 1000, event: { v: 1, ...event } as SessionEvent } as Numbered),
  )
  return transcript
}

describe('the transcript', () => {
  const started = (id: string, job: string) =>
    ({
      type: 'ToolResult',
      id,
      name: 'bash',
      outcome: 'completed',
      output: `Started in the background as ${job}. Its output comes in a later message when it ends.`,
      answer: null,
      rule: '',
      message: '',
    }) as const

  it('follows a background command: its output between turns, then its end', () => {
    const transcript = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command": "make", "background": true}' },
      started('c1', 'bg1'),
      { type: 'TurnEnded', outcome: 'done' },
      { type: 'ToolOutput', id: 'c1', name: 'bash', stream: 'stdout', data: 'building\n' },
    )
    const [shell] = runningShells(transcript)
    expect(shell?.background).toMatchObject({ job: 'bg1', output: 'building\n' })
    expect(shell?.output).toMatch(/^Started in the background/)
    fold(transcript, {
      seq: 99,
      at: 0,
      event: { v: 1, type: 'BackgroundEnded', id: 'c1', job: 'bg1', outcome: 'done', how: 'exited with code 2 after 3s', seconds: 3, code: 2 },
    })
    expect(runningShells(transcript)).toEqual([])
    expect(shell?.background?.ended).toEqual({ outcome: 'done', how: 'exited with code 2 after 3s', code: 2, seconds: 3 })
  })

  it("the chat's shells: those that ran, newest first, the running ones known", () => {
    const transcript = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command": "make"}' },
      { type: 'ToolStarted', id: 'c1', name: 'bash' },
      { type: 'ToolResult', id: 'c1', name: 'bash', outcome: 'completed', output: 'ok' },
      { type: 'ToolCall', id: 'c2', name: 'bash', args: '{"command": "rm -rf /"}' },
      { type: 'ToolResult', id: 'c2', name: 'bash', outcome: 'denied', output: 'denied' },
      { type: 'ToolCall', id: 'c3', name: 'read', args: '{"path": "a"}' },
      { type: 'ToolStarted', id: 'c3', name: 'read' },
      { type: 'ToolCall', id: 'c4', name: 'bash', args: '{"command": "sleep 9"}' },
      { type: 'ToolStarted', id: 'c4', name: 'bash' },
    )
    expect(shells(transcript).map((tool) => tool.id)).toEqual(['c4', 'c1'])
    expect(runningShells(transcript).map((tool) => tool.id)).toEqual(['c4'])
    expect(shells(transcript)[0]?.started).toBe(9000)
  })

  it('a background command read back ends with its note, or is gone with its moka', () => {
    const transcript = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command": "a", "background": true}' },
      started('c1', 'bg1'),
      { type: 'ToolCall', id: 'c2', name: 'bash', args: '{"command": "b", "background": true}' },
      started('c2', 'bg2'),
      { type: 'BackgroundDone', message_id: 'n1', label: 'bg1 was killed by the user after 4s · a' },
      { type: 'Restored' },
    )
    const tools = transcript.items[0]!.kind === 'assistant' ? transcript.items[0]!.parts : []
    expect(tools.map((tool) => (tool.kind === 'tool' ? tool.background?.ended?.outcome : undefined))).toEqual(['killed', 'gone'])
    expect(runningShells(transcript)).toEqual([])
  })

  it('draws a turn: the message, the thinking, the reply', () => {
    const { items } = transcriptOf(
      { type: 'User', text: 'hi' },
      { type: 'Start', role: 'user', message_id: 'u1' },
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'Reasoning', text: 'let me ', seconds: null },
      { type: 'Reasoning', text: 'think', seconds: null },
      { type: 'Token', text: 'Hello ' },
      { type: 'Token', text: 'there' },
      { type: 'TurnEnded', outcome: 'done' },
    )
    expect(items.map((item) => item.kind)).toEqual(['user', 'assistant'])
    const [thinking, text] = items[1]!.kind === 'assistant' ? items[1]!.parts : []
    expect(thinking).toMatchObject({ kind: 'thinking', text: 'let me think', startedAt: 3000, endedAt: 5000 })
    expect(thoughtFor(thinking as never)).toBe('Thought for 2s')
    expect(text).toEqual({ kind: 'text', text: 'Hello there' })
  })

  it('follows a tool call from its draft to its result', () => {
    const { items } = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'ToolCallDraft', id: '', name: 'bash', args: '{"comm' },
      { type: 'ToolCallDraft', id: 'c1', name: 'bash', args: '{"command": "ls"}' },
      { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command": "ls"}' },
      { type: 'PermissionRequest', id: 'c1', name: 'bash', args: '{}', prompt: '', auto: true, diff: '', rule: '' },
      { type: 'ToolStarted', id: 'c1', name: 'bash' },
      { type: 'ToolOutput', id: 'c1', name: 'bash', stream: 'stdout', data: 'a\n' },
      { type: 'ToolResult', id: 'c1', name: 'bash', outcome: 'completed', output: 'a\nb\n[exit:0]', answer: null, rule: '', message: '' },
    )
    const parts = items[0]!.kind === 'assistant' ? items[0]!.parts : []
    expect(parts).toHaveLength(1)
    expect(parts[0]).toMatchObject({ kind: 'tool', id: 'c1', state: 'done', auto: true, outcome: 'completed' })
  })

  it('keeps a thinking still running open', () => {
    const { items } = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'Reasoning', text: 'hmm', seconds: null },
    )
    const part = items[0]!.kind === 'assistant' ? items[0]!.parts[0] : undefined
    expect(thoughtFor(part as never)).toBeNull()
  })

  it('uses the saved duration of a past thinking', () => {
    const { items } = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'Reasoning', text: 'hmm', seconds: 12.4 },
      { type: 'Token', text: 'ok' },
    )
    const part = items[0]!.kind === 'assistant' ? items[0]!.parts[0] : undefined
    expect(thoughtFor(part as never)).toBe('Thought for 12s')
  })

  it('shows errors, failures and a stopped turn as notices', () => {
    const { items } = transcriptOf(
      { type: 'Failure', message: 'moka could not start: no server' },
      { type: 'Error', message: 'HTTP 500' },
      { type: 'TurnEnded', outcome: 'stopped' },
    )
    expect(items).toMatchObject([
      { kind: 'notice', level: 'error', text: 'moka could not start: no server' },
      { kind: 'notice', level: 'error', text: 'HTTP 500' },
      { kind: 'notice', level: 'info', text: 'stopped' },
    ])
  })

  it('skips an event it already has (a window catching up)', () => {
    const transcript = transcriptOf({ type: 'User', text: 'once' })
    fold(transcript, { seq: 1, at: 0, event: { v: 1, type: 'User', text: 'once' } })
    expect(transcript.items).toHaveLength(1)
  })
})

describe('transcript edge cases', () => {
  it('updates an exact tool id without taking a trailing unnamed draft', () => {
    const { items } = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command":"ls"}' },
      { type: 'ToolCallDraft', id: '', name: 'bash', args: '{"command":"next' },
      {
        type: 'ToolResult',
        id: 'c1',
        name: 'bash',
        outcome: 'completed',
        output: 'done',
        answer: null,
        rule: '',
        message: '',
      },
    )
    const parts = items[0]!.kind === 'assistant' ? items[0]!.parts : []
    expect(parts).toHaveLength(2)
    expect(parts[0]).toMatchObject({ kind: 'tool', id: 'c1', state: 'done', output: 'done' })
    expect(parts[1]).toMatchObject({ kind: 'tool', id: '', state: 'draft', args: '{"command":"next' })
  })

  it('ignores late output for an ended background call without opening a reply', () => {
    const transcript = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command":"make","background":true}' },
      {
        type: 'ToolResult',
        id: 'c1',
        name: 'bash',
        outcome: 'completed',
        output: 'Started in the background as bg1. Its output comes in a later message when it ends.',
        answer: null,
        rule: '',
        message: '',
      },
      { type: 'TurnEnded', outcome: 'done' },
    )
    fold(transcript, {
      seq: 5,
      at: 4000,
      event: {
        v: 1,
        type: 'BackgroundEnded',
        id: 'c1',
        job: 'bg1',
        outcome: 'done',
        how: 'exited with code 0 after 1s',
        seconds: 1,
        code: 0,
      },
    })
    fold(transcript, {
      seq: 6,
      at: 5000,
      event: { v: 1, type: 'BackgroundDone', message_id: 'n1', label: 'bg1 exited with code 0 after 1s · done' },
    })
    fold(transcript, {
      seq: 7,
      at: 6000,
      event: { v: 1, type: 'ToolOutput', id: 'c1', name: 'bash', stream: 'stdout', data: 'late\n' },
    })
    expect(transcript.items.map((item) => item.kind)).toEqual(['assistant', 'background'])
    const parts = transcript.items[0]!.kind === 'assistant' ? transcript.items[0]!.parts : []
    expect(parts).toHaveLength(1)
    expect(parts[0]).toMatchObject({ kind: 'tool', id: 'c1', state: 'done' })
  })

  it('does not bind Start to a user message that already failed or was answered', () => {
    const failed = transcriptOf(
      { type: 'User', text: 'failed' },
      { type: 'Failure', message: 'could not start' },
      { type: 'Start', role: 'user', message_id: 'u1' },
    )
    expect(failed.items[0]).not.toHaveProperty('id')
    const answered = transcriptOf(
      { type: 'User', text: 'answered' },
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'Start', role: 'user', message_id: 'u2' },
    )
    expect(answered.items[0]).not.toHaveProperty('id')
    const sent = transcriptOf({ type: 'User', text: 'sent' }, { type: 'Start', role: 'user', message_id: 'u3' })
    expect(sent.items[0]).toMatchObject({ kind: 'user', id: 'u3' })
  })

  it('only makes data URLs for supported tool image types', () => {
    const result = (id: string, mime: string) =>
      ({
        type: 'ToolResult',
        id,
        name: 'read',
        outcome: 'completed',
        output: '',
        answer: null,
        rule: '',
        message: '',
        image: { name: id, mime, data: 'abc' },
      }) as const
    const { items } = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      result('c1', 'image/svg+xml'),
      result('c2', 'image/png'),
    )
    const parts = items[0]!.kind === 'assistant' ? items[0]!.parts : []
    expect(parts[0]).not.toHaveProperty('image')
    expect(parts[1]).toMatchObject({ kind: 'tool', id: 'c2', image: { url: 'data:image/png;base64,abc' } })
  })

  it('ends earlier thinking when a notice intervenes and the turn ends', () => {
    const { items } = transcriptOf(
      { type: 'Start', role: 'assistant', message_id: 'a1' },
      { type: 'Reasoning', text: 'thinking', seconds: null },
      { type: 'Notice', level: 'info', message: 'background update' },
      { type: 'TurnEnded', outcome: 'done' },
    )
    const part = items[0]!.kind === 'assistant' ? items[0]!.parts[0] : undefined
    expect(part).toMatchObject({ kind: 'thinking', endedAt: 3000 })
  })
})

describe('what waits for the user', () => {
  const ask = { type: 'PermissionRequest', id: 'c1', name: 'bash', args: '{"command": "rm x"}', prompt: '', auto: false, diff: '', rule: '' } as const
  const questions = {
    type: 'Questions',
    items: [
      { id: 'q1', question: 'Which?', options: ['a', 'b'], multiple: false, label: '' },
      { id: 'q2', question: 'Why?', options: [], multiple: false, label: '' },
    ],
  } as const
  const start = { type: 'Start', role: 'assistant', message_id: 'a1' } as const

  it('is a tool call to approve, until it runs', () => {
    const transcript = transcriptOf(start, { type: 'ToolCall', id: 'c1', name: 'bash', args: '{}' }, ask)
    expect(waiting(transcript, 'approval')).toMatchObject({ kind: 'approval', tool: { id: 'c1', state: 'waiting' } })
    fold(transcript, { seq: 4, at: 0, event: { v: 1, type: 'ToolStarted', id: 'c1', name: 'bash' } })
    expect(waiting(transcript, 'approval')).toBeUndefined()
  })

  it('is the questions, until every one has its answer', () => {
    const transcript = transcriptOf(start, questions)
    expect(waiting(transcript, 'question')).toMatchObject({ kind: 'questions', form: { state: 'waiting' } })
    const result = (id: string, answer: { choices: string[]; text: string }) =>
      ({ v: 1, type: 'ToolResult', id, name: 'ask', outcome: 'completed', output: '', answer, rule: '', message: '' }) as const
    fold(transcript, { seq: 3, at: 0, event: result('q1', { choices: ['b'], text: '' }) })
    expect(waiting(transcript, 'question')).toBeDefined()
    fold(transcript, { seq: 4, at: 0, event: result('q2', { choices: [], text: 'because' }) })
    expect(waiting(transcript, 'question')).toBeUndefined()
    const form = transcript.items[0]!.kind === 'assistant' ? transcript.items[0]!.parts.find((part) => part.kind === 'questions') : undefined
    expect(form).toMatchObject({ state: 'answered', answers: { q1: { choices: ['b'] }, q2: { text: 'because' } } })
  })

  it("follows the session's status: the transcript only says which call", () => {
    const transcript = transcriptOf(start, { type: 'ToolCall', id: 'c1', name: 'bash', args: '{}' }, ask, questions)
    expect(waiting(transcript, 'running')).toBeUndefined()
    expect(waiting(transcript, 'approval')?.kind).toBe('approval')
    expect(waiting(transcript, 'question')?.kind).toBe('questions')
  })

  it('is nothing once the turn ended', () => {
    const transcript = transcriptOf(start, ask, questions, { type: 'TurnEnded', outcome: 'stopped' })
    expect(waiting(transcript, 'approval')).toBeUndefined()
    const parts = transcript.items[0]!.kind === 'assistant' ? transcript.items[0]!.parts : []
    expect(parts).toMatchObject([{ kind: 'tool', outcome: 'stopped' }, { kind: 'questions', state: 'closed' }])
  })

  it('keeps an approval waiting across background and notice items', () => {
    const transcript = transcriptOf(start, ask)
    fold(transcript, {
      seq: 3,
      at: 0,
      event: { v: 1, type: 'BackgroundDone', message_id: 'n1', label: 'bg1 exited with code 0 after 1s · done' },
    })
    expect(waiting(transcript, 'approval')).toMatchObject({
      kind: 'approval',
      tool: { id: 'c1', name: 'bash', args: '{"command": "rm x"}', state: 'waiting' },
    })
    fold(transcript, { seq: 4, at: 0, event: { v: 1, type: 'Notice', level: 'info', message: 'update' } })
    expect(waiting(transcript, 'approval')?.kind).toBe('approval')
    fold(transcript, { seq: 5, at: 0, event: { v: 1, type: 'TurnEnded', outcome: 'stopped' } })
    expect(waiting(transcript, 'approval')).toBeUndefined()
    const parts = transcript.items[0]!.kind === 'assistant' ? transcript.items[0]!.parts : []
    expect(parts).toMatchObject([{ kind: 'tool', id: 'c1', state: 'done', outcome: 'stopped' }])
  })

  it('keeps questions waiting across a notice and closes them at turn end', () => {
    const transcript = transcriptOf(start, questions, { type: 'Notice', level: 'info', message: 'update' })
    expect(waiting(transcript, 'question')).toMatchObject({ kind: 'questions', form: { state: 'waiting' } })
    fold(transcript, { seq: 4, at: 0, event: { v: 1, type: 'TurnEnded', outcome: 'stopped' } })
    expect(waiting(transcript, 'question')).toBeUndefined()
    const parts = transcript.items[0]!.kind === 'assistant' ? transcript.items[0]!.parts : []
    expect(parts).toMatchObject([{ kind: 'questions', state: 'closed' }])
  })

  it('dismisses a question form when its result was not successful', () => {
    const transcript = transcriptOf(start, { ...questions, items: [questions.items[0]!] })
    fold(transcript, {
      seq: 3,
      at: 0,
      event: {
        v: 1,
        type: 'ToolResult',
        id: 'q1',
        name: 'ask',
        outcome: 'denied',
        output: '',
        answer: null,
        rule: '',
        message: '',
      },
    })
    const item = transcript.items[0]
    const form = item?.kind === 'assistant' ? item.parts.find((part) => part.kind === 'questions') : undefined
    expect(form).toMatchObject({ state: 'dismissed', answers: { q1: null } })
    expect(waiting(transcript, 'question')).toBeUndefined()
  })
})

describe('messages sent while a turn runs', () => {
  const approval = [
    { type: 'User', text: 'list it' },
    { type: 'Start', role: 'user', message_id: 'u1' },
    { type: 'Start', role: 'assistant', message_id: 'a1' },
    { type: 'ToolCall', id: 'c1', name: 'bash', args: '{"command":"ls"}' },
    { type: 'PermissionRequest', id: 'c1', name: 'bash', args: '', prompt: '', auto: false, diff: '', rule: '' },
  ] as const

  it('wait apart, and leave the approval waiting', () => {
    const transcript = transcriptOf(...approval, { type: 'User', text: 'status?', queued: true })
    expect(transcript.queued).toEqual([{ seq: 6, text: 'status?' }])
    expect(transcript.items.map((item) => item.kind)).toEqual(['user', 'assistant'])
    expect(waiting(transcript, 'approval')?.kind).toBe('approval')
  })

  it('clears held messages when moka is ready', () => {
    const transcript = transcriptOf(
      { type: 'User', text: 'held', queued: true },
      {
        type: 'Ready',
        protocol: 1,
        moka: 'test',
        server: 'fake',
        model: 'fake-model',
        effort: null,
        role: 'careful',
        sandbox: null,
        tools: [],
        history: [],
      },
    )
    expect(transcript.queued).toEqual([])
  })

  it('join the conversation when moka takes them, in order', () => {
    const transcript = transcriptOf(
      ...approval,
      { type: 'User', text: 'first', queued: true },
      { type: 'User', text: 'second', queued: true },
      { type: 'Steered', key: 1, message_id: 'u2' },
    )
    expect(transcript.items.at(-1)).toMatchObject({ kind: 'user', text: 'first', id: 'u2' })
    expect(transcript.queued.map((one) => one.text)).toEqual(['second'])
  })

  it('start the next turn when the turn ends first (or is stopped)', () => {
    const transcript = transcriptOf(
      ...approval,
      { type: 'User', text: 'do this instead', queued: true },
      { type: 'TurnEnded', outcome: 'stopped' },
      { type: 'Start', role: 'user', message_id: 'u2' },
      { type: 'Start', role: 'assistant', message_id: 'a2' },
    )
    expect(transcript.queued).toEqual([])
    expect(transcript.items.map((item) => item.kind)).toEqual(['user', 'assistant', 'notice', 'user', 'assistant'])
    expect(transcript.items[3]).toMatchObject({ text: 'do this instead', id: 'u2' })
  })
})

describe('tool lines', () => {
  it('shows the main argument of a known tool', () => {
    expect(callSummary('bash', '{"command": "pytest -x"}')).toBe('pytest -x')
    expect(callSummary('bash', '{"command": "make", "background": true}')).toBe('make  (background)')
    expect(callSummary('read', '{"path": "src/a.ts"}')).toBe('src/a.ts')
    expect(callSummary('grep', '{"pattern": "x"}')).toBe('{"pattern":"x"}')
    expect(callSummary('bash', '{"comm')).toBe('{"comm')
  })

  it('reads the exit code out of the output', () => {
    expect(resultStatus('completed', 'fail\n[exit:1]')).toEqual({ status: 'exit 1', output: 'fail' })
    expect(resultStatus('completed', 'done')).toEqual({ status: 'ok', output: 'done' })
    expect(resultStatus('denied', 'no')).toEqual({ status: 'denied', output: 'no' })
  })
})

describe('the context count', () => {
  it('is what the server held after the last reply: the request plus the answer', () => {
    const usage = { tokens: 0, tokens_per_second: 0, ttft_ms: null, duration_ms: null, total_tokens: null, reasoning_tokens: null }
    expect(transcriptOf({ type: 'User', text: 'hi' }).context).toBeNull()
    expect(
      transcriptOf(
        { type: 'Usage', ...usage, prompt_tokens: 100, completion_tokens: 10 },
        { type: 'Usage', ...usage, prompt_tokens: 5000, completion_tokens: null },
        // Live usage while streaming says nothing of the prompt: the count stays.
        { type: 'Usage', ...usage, prompt_tokens: null, completion_tokens: 3 },
      ).context,
    ).toBe(5000)
  })

  it('is written short', () => {
    expect([950, 12_345, 32_768, 200_000, 1_048_576].map(short)).toEqual(['950', '12.3k', '32.8k', '200k', '1M'])
  })
})

describe('bash output streams', () => {
  it('split on moka markers, keeping their order', () => {
    expect(streams('[stdout]\ntotal 4\n\n[stderr]\noops\n')).toEqual([
      { name: 'stdout', text: 'total 4' },
      { name: 'stderr', text: 'oops' },
    ])
    expect(streams('plain')).toEqual([{ name: '', text: 'plain' }])
    expect(streams('[stdout]\n\n[stderr]\nonly errors')).toEqual([{ name: 'stderr', text: 'only errors' }])
  })
})

describe('times', () => {
  it('are written relative, then as a date', () => {
    const now = Date.parse('2026-12-05T12:00:00Z')
    const before = (minutes: number) => new Date(now - minutes * 60_000).toISOString()
    expect([0.5, 5, 180, 60 * 49].map((minutes) => ago(before(minutes), now))).toEqual([
      'just now',
      '5 min ago',
      '3 h ago',
      '2 d ago',
    ])
    expect(ago(before(60 * 24 * 30), now)).toBe(new Date(before(60 * 24 * 30)).toLocaleDateString())
  })
})
