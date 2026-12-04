/**
 * The transcript, folded from a session's numbered events. One code path for
 * live events and for a past session's (the conversation reader sends the
 * same ones). `fold` mutates: the window runs it inside a Solid store's
 * `produce`, tests on a plain object.
 */
import type { Numbered, ToolOutcome } from '../../core/events'

export interface Thinking {
  kind: 'thinking'
  text: string
  /** As moka saved it (a past session). */
  seconds: number | null
  /** Live: when the first and the last of its events came (ms). */
  startedAt: number
  endedAt: number | null
}

export interface Text {
  kind: 'text'
  text: string
}

export type ToolState = 'draft' | 'called' | 'waiting' | 'running' | 'done'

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
}

export type Part = Thinking | Text | Tool

export type Item =
  | { kind: 'user'; seq: number; text: string }
  | { kind: 'assistant'; seq: number; parts: Part[] }
  | { kind: 'notice'; seq: number; level: 'info' | 'error'; text: string }
  | { kind: 'background'; seq: number; label: string }
  | { kind: 'compaction'; seq: number; state: 'running' | 'done' | 'failed'; text: string }

export interface Transcript {
  items: Item[]
  /** The last event folded in. */
  last: number
}

export function emptyTranscript(): Transcript {
  return { items: [], last: 0 }
}

/** Folds one event in; an event already folded (seq ≤ last) is skipped. */
export function fold(transcript: Transcript, { seq, at, event }: Numbered): void {
  if (seq <= transcript.last) return
  transcript.last = seq
  const { items } = transcript

  switch (event.type) {
    case 'User':
      items.push({ kind: 'user', seq, text: event.text })
      return
    case 'Start':
      if (event.role === 'assistant') items.push({ kind: 'assistant', seq, parts: [] })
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
    case 'ToolStarted':
      toolPart(transcript, seq, at, event.id).state = 'running'
      return
    case 'ToolOutput':
      toolPart(transcript, seq, at, event.id).output += event.data
      return
    case 'ToolResult': {
      const tool = toolPart(transcript, seq, at, event.id)
      Object.assign(tool, { state: 'done', outcome: event.outcome, output: event.output })
      return
    }
    case 'Error':
    case 'Failure':
      items.push({ kind: 'notice', seq, level: 'error', text: event.message })
      return
    case 'Notice':
      items.push({ kind: 'notice', seq, level: event.level, text: event.message })
      return
    case 'BackgroundDone':
      items.push({ kind: 'background', seq, label: event.label })
      return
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
      if (event.type === 'CompactionFailed') {
        items.push({ kind: 'notice', seq, level: 'error', text: event.message })
      }
      return
    }
    case 'TurnEnded':
      endThinking(transcript, at)
      if (event.outcome === 'stopped') items.push({ kind: 'notice', seq, level: 'info', text: 'stopped' })
      return
    // Questions come with phase 4; Steered, Usage, Done and Ready draw nothing.
    default:
      return
  }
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

/** "thought for 12s", or null while it thinks. */
export function thoughtFor(part: Thinking): string | null {
  const seconds = part.seconds ?? (part.endedAt === null ? null : (part.endedAt - part.startedAt) / 1000)
  if (seconds === null) return null
  return `thought for ${Math.max(1, Math.round(seconds))}s`
}
