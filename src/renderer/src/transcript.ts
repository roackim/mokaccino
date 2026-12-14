/**
 * The transcript, folded from a session's numbered events. One code path for
 * live events and for a past session's (the conversation reader sends the
 * same ones). `fold` mutates: the window runs it inside a Solid store's
 * `produce`, tests on a plain object.
 */
import { backgroundJob, type Answer, type ImageShown, type Numbered, type Question, type Status, type ToolOutcome } from '../../shared'

export interface Thinking {
  kind: 'thinking'
  text: string
  /** As moka saved it (a past session). */
  seconds: number | null
  /** Live: when the first and the last of its events came (ms). */
  startedAt: number
  endedAt: number | null
}

interface Text {
  kind: 'text'
  text: string
}

type ToolState = 'draft' | 'called' | 'waiting' | 'running' | 'done'

export interface Tool {
  kind: 'tool'
  id: string
  name: string
  args: string
  state: ToolState
  /** Streamed while it runs, then the result's output. */
  output: string
  outcome: ToolOutcome | null
  /** A policy decided without asking the user. */
  auto: boolean
  /** The diff an edit makes ("" when none). */
  diff: string
  /** The image it gave the model (a `read` of an image file). */
  image?: ImageShown
  /** When it started running (ms). */
  started?: number
  /** A bash call sent to the background: its job, its output as it comes, how it ended (none: it runs). */
  background?: Background
}

export interface Background {
  job: string
  /** When it started (ms). */
  started: number
  output: string
  ended?: { outcome: 'done' | 'failed' | 'killed' | 'gone'; how: string; code: number | null; seconds: number | null }
}

/** The agent's questions (one form for adjacent `ask` calls), and their answers. */
export interface Questions {
  kind: 'questions'
  items: Question[]
  /** By question id; null when answered with nothing. */
  answers: Record<string, Answer | null>
  state: 'waiting' | 'answered' | 'dismissed' | 'closed'
}

export type Part = Thinking | Text | Tool | Questions

export type Item =
  /** `id`: moka's history entry, once moka has said it (an edit cuts from it). */
  | { kind: 'user'; seq: number; text: string; id?: string; images?: ImageShown[] }
  | { kind: 'assistant'; seq: number; parts: Part[]; id?: string }
  | { kind: 'notice'; seq: number; level: 'info' | 'error'; text: string }
  | { kind: 'background'; seq: number; label: string }
  | { kind: 'compaction'; seq: number; state: 'running' | 'done' | 'failed'; text: string }

/** A message sent while a turn ran, not taken by moka yet. */
export interface Queued {
  seq: number
  text: string
  images?: ImageShown[]
}

export interface Transcript {
  items: Item[]
  /** Sent while a turn ran: moka takes them at its next step, or as the next turns, in order. */
  queued: Queued[]
  /** The last event folded in. */
  last: number
  /** The tokens the context holds after the last reply (moka's `context_tokens`), when known. */
  context: number | null
  /** `context` is moka's estimate for a past conversation, not a count. */
  estimated: boolean
}

export function emptyTranscript(): Transcript {
  return { items: [], queued: [], last: 0, context: null, estimated: false }
}

/** Folds one event in; an event already folded (seq ≤ last) is skipped. */
export function fold(transcript: Transcript, { seq, at, event }: Numbered): void {
  if (seq <= transcript.last) return
  transcript.last = seq
  const { items } = transcript

  switch (event.type) {
    case 'User':
      if (event.queued) {
        transcript.queued.push({ seq, text: event.text, ...(event.images && { images: event.images }) })
        return
      }
      items.push({ kind: 'user', seq, text: event.text, ...(event.images && { images: event.images }) })
      return
    case 'Steered':
      // moka took the first message held: it joins the conversation here.
      unqueue(transcript, event.message_id)
      return
    case 'Start':
      if (event.role === 'assistant') items.push({ kind: 'assistant', seq, parts: [], id: event.message_id })
      else {
        // The user's message just sent (or read back) gets its id; else a held one starts its turn.
        const sent = items.findLast((item) => item.kind === 'user')
        if (sent?.kind === 'user' && !sent.id) sent.id = event.message_id
        else unqueue(transcript, event.message_id)
      }
      return
    case 'Reset':
      // The conversation was cut back: what follows is the whole of it.
      items.length = 0
      transcript.queued.length = 0
      transcript.context = null
      transcript.estimated = false
      return
    case 'Reasoning': {
      const parts = assistant(transcript, seq)
      const last = parts.at(-1)
      if (last?.kind === 'thinking' && last.endedAt === null) {
        last.text += event.text
        if (event.seconds !== null) last.seconds = event.seconds
      } else {
        parts.push({ kind: 'thinking', text: event.text, seconds: event.seconds, startedAt: at, endedAt: null })
      }
      return
    }
    case 'Token': {
      const parts = assistant(transcript, seq, at)
      const last = parts.at(-1)
      if (last?.kind === 'text') last.text += event.text
      else parts.push({ kind: 'text', text: event.text })
      return
    }
    case 'ToolCallDraft': {
      const tool = toolPart(transcript, seq, at, event.id)
      tool.name = event.name || tool.name
      tool.args = event.args
      return
    }
    case 'ToolCall': {
      const tool = toolPart(transcript, seq, at, event.id)
      Object.assign(tool, { name: event.name, args: event.args, state: 'called' })
      return
    }
    case 'PermissionRequest': {
      const tool = toolPart(transcript, seq, at, event.id)
      tool.auto = event.auto
      tool.diff = event.diff
      if (!event.auto && tool.state !== 'done') tool.state = 'waiting'
      return
    }
    case 'ToolStarted': {
      const tool = toolPart(transcript, seq, at, event.id)
      tool.state = 'running'
      tool.started = at
      return
    }
    case 'ToolOutput': {
      // A background command's, between turns too: to its call, wherever it is.
      const running = runningBackground(transcript, event.id)
      if (running) running.output += event.data
      else toolPart(transcript, seq, at, event.id).output += event.data
      return
    }
    case 'BackgroundEnded': {
      const running = runningBackground(transcript, event.id)
      if (running) running.ended = { outcome: event.outcome, how: event.how, code: event.code, seconds: event.seconds }
      return
    }
    case 'Ready':
    case 'Restored':
      // A new moka (or a conversation read back): the background commands of before are gone.
      for (const one of backgrounds(transcript)) one.ended ??= { outcome: 'gone', how: 'stopped: moka restarted', code: null, seconds: null }
      return
    case 'ToolResult': {
      const tool = toolPart(transcript, seq, at, event.id)
      Object.assign(tool, { state: 'done', outcome: event.outcome, output: event.output })
      const job = event.outcome === 'completed' ? backgroundJob(event.name, event.output) : undefined
      if (job) tool.background = { job, started: at, output: '' }
      if (event.image?.data) {
        tool.image = { n: 0, name: event.image.name, url: `data:${event.image.mime};base64,${event.image.data}` }
      }
      const form = questionsWith(transcript, event.id)
      if (form) {
        form.answers[event.id] = event.answer
        if (event.outcome === 'cancelled') form.state = 'dismissed'
        else if (form.items.every((item) => item.id in form.answers)) form.state = 'answered'
      }
      return
    }
    case 'Questions':
      assistant(transcript, seq, at).push({ kind: 'questions', items: event.items, answers: {}, state: 'waiting' })
      return
    case 'Error':
    case 'Failure':
      items.push({ kind: 'notice', seq, level: 'error', text: event.message })
      return
    case 'Notice':
      items.push({ kind: 'notice', seq, level: event.level, text: event.message })
      return
    case 'BackgroundDone': {
      items.push({ kind: 'background', seq, label: event.label })
      // Read back (no BackgroundEnded then): its note says how it ended.
      const [job, ...rest] = event.label.split(' ')
      const one = backgrounds(transcript).findLast((tool) => tool.job === job && !tool.ended)
      if (one) {
        const how = rest.join(' ').split(' · ')[0]!
        const code = /^exited with code (-?\d+)/.exec(how)
        const after = /after (\d+)s/.exec(how)
        one.ended = {
          outcome: how.startsWith('was killed') ? 'killed' : code ? 'done' : 'failed',
          how,
          code: code ? Number(code[1]) : null,
          seconds: after ? Number(after[1]) : null,
        }
      }
      return
    }
    case 'CompactionStarted':
      items.push({ kind: 'compaction', seq, state: 'running', text: '' })
      return
    case 'CompactionText': {
      const last = items.at(-1)
      if (last?.kind === 'compaction') last.text += event.text
      return
    }
    case 'Compacted':
    case 'CompactionFailed': {
      const last = items.findLast((item) => item.kind === 'compaction' && item.state === 'running')
      if (last?.kind === 'compaction') last.state = event.type === 'Compacted' ? 'done' : 'failed'
      // No reply has counted the context since: moka's estimate, until the next one.
      if (event.type === 'Compacted' && typeof event.tokens === 'number') {
        transcript.context = event.tokens
        transcript.estimated = true
      }
      if (event.type === 'CompactionFailed') {
        items.push({ kind: 'notice', seq, level: 'error', text: event.message })
      }
      return
    }
    case 'TurnEnded':
      endThinking(transcript, at)
      closeWaiting(transcript)
      if (event.outcome === 'stopped') items.push({ kind: 'notice', seq, level: 'info', text: 'stopped' })
      return
    case 'Usage':
      // What the server held after the reply: the request plus the answer.
      if (event.prompt_tokens !== null) {
        transcript.context = event.prompt_tokens + (event.completion_tokens ?? 0)
        transcript.estimated = false
      }
      return
    case 'ContextEstimate':
      transcript.context = event.tokens
      transcript.estimated = true
      return
    // Done and Ready draw nothing.
    default:
      return
  }
}

/** The bash calls running in the background, oldest first. */
export function runningShells(transcript: Transcript): Tool[] {
  return shells(transcript).filter(shellRuns)
}

/** The chat's bash commands that ran or run (in the background too), newest first. */
export function shells(transcript: Transcript): Tool[] {
  const found: Tool[] = []
  for (const item of transcript.items) {
    if (item.kind !== 'assistant') continue
    for (const part of item.parts) {
      if (part.kind === 'tool' && part.name === 'bash' && (part.background || part.state === 'running' || part.started !== undefined || (part.state === 'done' && part.outcome === 'completed')))
        found.push(part)
    }
  }
  return found.reverse()
}

/** A bash command still running: in the background, or the turn waits on it. */
export function shellRuns(tool: Tool): boolean {
  return tool.background ? !tool.background.ended : tool.state === 'running'
}

/** The background commands of the transcript, oldest first. */
export function backgrounds(transcript: Transcript): Background[] {
  const found: Background[] = []
  for (const item of transcript.items) {
    if (item.kind !== 'assistant') continue
    for (const part of item.parts) if (part.kind === 'tool' && part.background) found.push(part.background)
  }
  return found
}

/** The background command of call `id`, still running (the latest first). */
function runningBackground(transcript: Transcript, id: string): Background | undefined {
  for (let at = transcript.items.length - 1; at >= 0; at--) {
    const item = transcript.items[at]!
    if (item.kind !== 'assistant') continue
    const tool = item.parts.find((part): part is Tool => part.kind === 'tool' && part.id === id)
    if (tool) return tool.background && !tool.background.ended ? tool.background : undefined
  }
  return undefined
}

/** The first message held joins the conversation, as moka's entry `id`. */
function unqueue(transcript: Transcript, id: string): void {
  const held = transcript.queued.shift()
  if (!held) return
  transcript.items.push({ kind: 'user', seq: held.seq, text: held.text, id, ...(held.images && { images: held.images }) })
}

/** The running reply's parts (a reply is opened if none is). */
function assistant(transcript: Transcript, seq: number, endThinkingAt?: number): Part[] {
  const last = transcript.items.at(-1)
  const parts = last?.kind === 'assistant' ? last.parts : open(transcript, seq)
  if (endThinkingAt !== undefined) endThinking(transcript, endThinkingAt)
  return parts
}

function open(transcript: Transcript, seq: number): Part[] {
  const item: Item = { kind: 'assistant', seq, parts: [] }
  transcript.items.push(item)
  return item.parts
}

/** The thinking ends when anything else comes. */
function endThinking(transcript: Transcript, at: number): void {
  const last = transcript.items.at(-1)
  if (last?.kind !== 'assistant') return
  const part = last.parts.at(-1)
  if (part?.kind === 'thinking' && part.endedAt === null) part.endedAt = at
}

function toolPart(transcript: Transcript, seq: number, at: number, id: string): Tool {
  const parts = assistant(transcript, seq, at)
  // Drafts may stream before the id is known: they belong to the last draft.
  const found = parts.findLast(
    (part): part is Tool => part.kind === 'tool' && (part.id === id || (!part.id && part.state === 'draft')),
  )
  if (found) {
    if (!found.id) found.id = id
    return found
  }
  const tool: Tool = {
    kind: 'tool',
    id,
    name: '',
    args: '',
    state: 'draft',
    output: '',
    outcome: null,
    auto: false,
    diff: '',
  }
  parts.push(tool)
  return tool
}

/** The questions form holding question `id`, in the running reply. */
function questionsWith(transcript: Transcript, id: string): Questions | undefined {
  const last = transcript.items.at(-1)
  if (last?.kind !== 'assistant') return undefined
  return last.parts.findLast(
    (part): part is Questions => part.kind === 'questions' && part.items.some((item) => item.id === id),
  )
}

/** A turn that ends leaves nothing waiting: what still waited was stopped. */
function closeWaiting(transcript: Transcript): void {
  const last = transcript.items.at(-1)
  if (last?.kind !== 'assistant') return
  for (const part of last.parts) {
    if (part.kind === 'tool' && part.state !== 'done') Object.assign(part, { state: 'done', outcome: 'stopped' })
    if (part.kind === 'questions' && part.state === 'waiting') part.state = 'closed'
  }
}

/** What waits for the user: a tool call to approve, or questions to answer. */
export type Waiting = { kind: 'approval'; tool: Tool } | { kind: 'questions'; form: Questions }

/**
 * What waits for the user, by the session's status (the core's, the one
 * source: the sidebar's state reads it too): the transcript only says
 * which call or which questions.
 */
export function waiting(transcript: Transcript, status: Status | undefined): Waiting | undefined {
  if (status !== 'approval' && status !== 'question') return undefined
  const last = transcript.items.at(-1)
  if (last?.kind !== 'assistant') return undefined
  for (const part of last.parts) {
    if (status === 'question' && part.kind === 'questions' && part.state === 'waiting') return { kind: 'questions', form: part }
    if (status === 'approval' && part.kind === 'tool' && part.state === 'waiting') return { kind: 'approval', tool: part }
  }
  return undefined
}

/** The tool call `id` in the transcript, if there. */
export function findTool(transcript: Transcript, id: string): Tool | undefined {
  for (const item of transcript.items) {
    if (item.kind !== 'assistant') continue
    const found = item.parts.find((part): part is Tool => part.kind === 'tool' && part.id === id)
    if (found) return found
  }
  return undefined
}

/** "thought for 12s", or null while it thinks. */
export function thoughtFor(part: Thinking): string | null {
  const seconds = part.seconds ?? (part.endedAt === null ? null : (part.endedAt - part.startedAt) / 1000)
  if (seconds === null) return null
  return `Thought for ${Math.max(1, Math.round(seconds))}s`
}
