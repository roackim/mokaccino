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

export type EventType = SessionEvent['type']
export type EventOf<T extends EventType> = Extract<SessionEvent, { type: T }>

/**
 * mokaccino's own events, numbered in the same stream as moka's. The
 * conversation reader (phase 5) sends the same ones for a past session.
 */
export type CoreEvent =
  /**
   * A message the user sent: a new turn, or a steer into the running one.
   * Its images sit where their `[image #n]` markers are in the text.
   */
  | (Base<'User'> & { text: string; images?: ImageShown[] })
  /** Something went wrong outside a turn: moka could not start, or died. */
  | (Base<'Failure'> & { message: string })
  /**
   * A past conversation's context size, estimated as moka does after
   * `--load` (characters / 3, from the last compaction): files keep no usage.
   */
  | (Base<'ContextEstimate'> & { tokens: number })
  /**
   * The conversation was cut back (an edit, a form redone): the events that
   * follow, read back from its file, replace the transcript.
   */
  | Base<'Reset'>

export type SessionEvent = MokaEvent | CoreEvent

// -- what the core tells the window (no Node types: the window reads them too)

/** What moka runs with. A missing value lets moka choose (its last one). */
export interface Settings {
  server?: string
  model?: string
  effort?: string
  role?: string
  /** A sandbox name, or null to run tools on the host. */
  sandbox?: string | null
}

/**
 * - `stopped`: no process (not started yet, or closed).
 * - `starting`: the process runs, `Ready` has not come.
 * - `idle`: waiting for a prompt.
 * - `running`: a turn runs.
 * - `approval`: the turn waits for the user to approve or deny a tool call.
 * - `question`: the turn waits for the user to answer the agent's questions.
 * - `crashed`: the process ended on its own.
 */
export type Status = 'stopped' | 'starting' | 'idle' | 'running' | 'approval' | 'question' | 'crashed'

export interface Numbered {
  seq: number
  /** When the core received it (ms since the epoch). */
  at: number
  event: SessionEvent
}

/** What a running turn is doing: thinking, writing its reply, running a tool, or compacting. */
export type Activity = { doing: 'thinking' | 'writing' | 'compacting' } | { doing: 'tool'; tool: string }

/** What can be chosen for a session (`moka list <what> --json`). */
export type ChoiceKind = 'servers' | 'models' | 'roles' | 'sandboxes'

/** A list of choices; `error` when moka could not list everything (a server down). */
export interface Choices {
  items: unknown[]
  error?: string
}

/** An image pasted into a message, as sent: its marker number, and its bytes in base64. */
export interface PastedImage {
  n: number
  name: string
  mime: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'
  data: string
}

/** An image a tool call returned (moka's image reference, plus its bytes in base64). */
export interface CallImage {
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

/** The image types moka takes (its `images.probe`). */
export const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'] as const

/** `[image #n]`: where a pasted image sits in a message's text. */
export const IMAGE_MARKER = /\[image #(\d+)\]/g

/** One model, as `moka list models --json` lists it. */
export interface ModelChoice {
  name: string
  server: string
  context_window: number | null
  /** Takes images: true, false, or null when the server does not say. */
  images: boolean | null
  efforts: string[]
  default: boolean
}

/** A role (shown as a "mode") or a sandbox, as `moka list` lists it. */
export interface NamedChoice {
  name: string
  description?: string | null
  default: boolean
}

/** An answer to one of the agent's questions (`ask`). */
export type Answers = Record<string, Answer>

/**
 * A project: a folder on a host. v1 has one host, this machine; the path
 * belongs to the host and is never resolved here.
 */
export interface Project {
  host: 'local'
  path: string
}

/** Why a session needs the user: it waits for an approval or an answer, or its turn ended. */
export type Attention = 'approval' | 'question' | 'done' | 'failed'

/** The tones a call can play (`chime.ts` has their notes). */
export const TONES = ['rise', 'tap', 'fall', 'bell', 'arpeggio', 'soft', 'none'] as const
export type Tone = (typeof TONES)[number]

/**
 * The accent colors to choose from, as they come (each can be adjusted, and
 * `custom` is the user's own). Not orange or yellow: they mean running and waiting.
 */
export const ACCENTS = {
  green: '#5fd38a',
  teal: '#3fd4c0',
  blue: '#5aa9ff',
  violet: '#a78bfa',
  pink: '#f472b6',
  coffee: '#c8956a',
  custom: '#9ab8ff',
} as const
export type Accent = keyof typeof ACCENTS

/** The color an accent has with the user's adjustments. */
export function accentColor(prefs: Pick<Prefs, 'accent' | 'accentColors'>, name: Accent = prefs.accent): string {
  return prefs.accentColors[name] ?? ACCENTS[name]
}

/** mokaccino's own settings (`settings.json`); see `CONFIG_KEYS.md`. */
export interface Prefs {
  /** Desktop notifications. */
  notifications: boolean
  /** A tone with each call. */
  sound: boolean
  /** The tone's volume, 0–100. */
  volume: number
  /** Which reasons call the user at all (notification, sound, taskbar hint). */
  notify: Record<Attention, boolean>
  /** The tone each reason plays. */
  sounds: Record<Attention, Tone>
  /** The color of focus, the send box, switches and checks (done stays green). */
  accent: Accent
  /** The user's own color for an accent, `#rrggbb` (the others are as they come). */
  accentColors: Partial<Record<Accent, string>>
  /**
   * What sends a message: `enter` (Shift+Enter: new line), `alt-enter` (Enter
   * sends, Alt+Enter or Shift+Enter: new line, as in Claude Code), or
   * `ctrl-enter` (Ctrl+Enter sends, Enter: new line).
   */
  send: 'enter' | 'alt-enter' | 'ctrl-enter'
  /** Sessions shown per project in the sidebar before "more…". */
  sidebarSessions: number
  /** Recent sessions on the home page (0: none). */
  recentSessions: number
}

/** The settings before any change (`CONFIG_KEYS.md` lists them). */
export const DEFAULT_PREFS: Prefs = {
  notifications: true,
  sound: true,
  volume: 50,
  notify: { approval: true, question: true, done: true, failed: true },
  sounds: { approval: 'tap', question: 'tap', done: 'rise', failed: 'fall' },
  accent: 'green',
  accentColors: {},
  send: 'enter',
  sidebarSessions: 5,
  recentSessions: 6,
}


/** What the window knows of a session besides its events. */
export interface SessionInfo {
  id: string
  project: Project
  /** Given by the user, else the first message; empty before any. */
  title: string
  status: Status
  lastOutcome?: TurnOutcome
  /** What moka runs with (as it said in `Ready`), or will run with on its next start. */
  settings: Settings
  /** What a running turn is doing right now (null between turns). */
  activity: Activity | null
  /** Its last turn ended (done or failed) while the user was not looking at it. */
  unseen: boolean
  /** ISO dates. */
  created: string
  updated: string
}

