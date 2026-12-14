/**
 * moka's events, as `moka serve` sends them (moka `harness/events.py`,
 * `to_json`): `{ v, type, ...fields }`. The two sides ship in lockstep, so
 * these types follow moka's dataclasses field for field. Plus mokaccino's own
 * events, numbered in the same stream.
 */

/** The version of the events' JSON form this build of mokaccino reads. */
export const EVENT_SCHEMA = 1
/** The `moka serve` protocol this build of mokaccino speaks. */
export const PROTOCOL = 1

interface Base<T extends string> {
  v: number
  type: T
}

export interface Answer {
  choices: string[]
  text: string
}

export interface Question {
  id: string
  question: string
  options: string[]
  multiple: boolean
  label: string
}

export type ToolOutcome = 'completed' | 'denied' | 'cancelled' | 'stopped' | 'error' | 'unknown'
export type TurnOutcome = 'done' | 'failed' | 'stopped'

/** A bash call's result when it went to the background: its job (`bg2`), else undefined. */
export const backgroundJob = (name: string, output: string): string | undefined =>
  name === 'bash' ? /^Started in the background as (bg\d+)\./.exec(output)?.[1] : undefined

export type MokaEvent =
  | (Base<'Start'> & { message_id: string; role: 'user' | 'assistant' })
  | (Base<'Steered'> & { key: unknown; message_id: string })
  | (Base<'BackgroundDone'> & { message_id: string; label: string })
  /**
   * A background command (the call `id`, `job` bg1…) ended, told at once,
   * between turns too (its note joins later, as `BackgroundDone`). While it
   * runs, its output comes as `ToolOutput` with its call's id.
   */
  | (Base<'BackgroundEnded'> & { id: string; job: string; outcome: 'done' | 'failed' | 'killed'; how: string; seconds: number; code: number | null })
  | (Base<'Token'> & { text: string })
  | (Base<'Reasoning'> & { text: string; seconds: number | null })
  | (Base<'ToolCallDraft'> & { id: string; name: string; args: string })
  | (Base<'ToolCall'> & { id: string; name: string; args: string })
  | (Base<'PermissionRequest'> & {
      id: string
      name: string
      args: string
      prompt: string
      auto: boolean
      diff: string
      rule: string
    })
  | (Base<'Questions'> & { items: Question[] })
  | (Base<'ToolStarted'> & { id: string; name: string })
  | (Base<'ToolOutput'> & { id: string; name: string; stream: 'stdout' | 'stderr'; data: string })
  | (Base<'ToolResult'> & {
      id: string
      name: string
      outcome: ToolOutcome
      output: string
      answer: Answer | null
      rule: string
      message: string
      /** The image the call gave the model (a `read` of an image file), with its bytes. */
      image?: CallImage | null
    })
  | (Base<'Usage'> & {
      tokens: number
      tokens_per_second: number
      ttft_ms: number | null
      duration_ms: number | null
      prompt_tokens: number | null
      completion_tokens: number | null
      total_tokens: number | null
      reasoning_tokens: number | null
      [more: string]: unknown
    })
  | (Base<'Error'> & { message: string })
  | (Base<'Notice'> & { message: string; level: 'info' | 'error' })
  | Base<'CompactionStarted'>
  | (Base<'CompactionText'> & { text: string })
  /** `tokens`: the context's estimated size after it (moka 2bd2b77 on). */
  | (Base<'Compacted'> & { marker_id: string; tokens?: number | null })
  | (Base<'CompactionFailed'> & { message: string })
  | Base<'Done'>
  | (Base<'Ready'> & {
      protocol: number
      moka: string
      server: string
      model: string
      effort: string | null
      role: string
      sandbox: string | null
      tools: string[]
      history: unknown[]
    })
  | (Base<'TurnEnded'> & { outcome: TurnOutcome })
  /**
   * A past conversation's context size (`moka replay`, last): moka's
   * estimate from the last compaction on; a file keeps no usage.
   */
  | (Base<'ContextEstimate'> & { tokens: number })

export type EventType = SessionEvent['type']
export type EventOf<T extends EventType> = Extract<SessionEvent, { type: T }>

/**
 * mokaccino's own events, numbered in the same stream as moka's. A past
 * session's `User` comes from `moka replay`'s `UserMessage`.
 */
type CoreEvent =
  /**
   * A message the user sent: a new turn, or a steer into the running one.
   * Its images sit where their `[image #n]` markers are in the text.
   */
  | (Base<'User'> & {
      text: string
      images?: ImageShown[]
      /**
       * Sent while a turn ran: moka holds it until the turn's next step
       * (`Steered`), or runs it as the next turn (its `Start`).
       */
      queued?: boolean
    })
  /** Something went wrong outside a turn: moka could not start, or died. */
  | (Base<'Failure'> & { message: string })
  /**
   * The conversation was cut back (an edit, a form redone): the events that
   * follow, read back from its file, replace the transcript.
   */
  | Base<'Reset'>
  /**
   * The events before it were read back from the conversation's file: a
   * background command started then no longer runs (its moka is gone).
   */
  | Base<'Restored'>

export type SessionEvent = MokaEvent | CoreEvent

/**
 * What `moka replay` sends (a conversation file as events): moka's, and
 * each user message, which live is mokaccino's own `User` (sent by it).
 * `data`: the image's base64, as the file kept it (null: none).
 */
export type ReplayEvent =
  | MokaEvent
  | (Base<'UserMessage'> & { message_id: string; text: string; images: { n: number; name: string; mime: string; data: string | null }[] })

/** An image a tool call returned (moka's image reference, plus its bytes in base64). */
interface CallImage {
  name: string
  mime: string
  data?: string | null
  width?: number
  height?: number
}

/** An image of a message, to show: `url` is a `data:` URL (empty when the file kept none). */
export interface ImageShown {
  n: number
  name: string
  url: string
}
