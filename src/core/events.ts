/**
 * moka's events, as `moka serve` sends them (moka `harness/events.py`,
 * `to_json`): `{ v, type, ...fields }`. The two sides ship in lockstep, so
 * these types follow moka's dataclasses field for field.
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

export type MokaEvent =
  | (Base<'Start'> & { message_id: string; role: 'user' | 'assistant' })
  | (Base<'Steered'> & { key: unknown; message_id: string })
  | (Base<'BackgroundDone'> & { message_id: string; label: string })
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
  | (Base<'Compacted'> & { marker_id: string })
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

export type EventType = MokaEvent['type']
export type EventOf<T extends EventType> = Extract<MokaEvent, { type: T }>
