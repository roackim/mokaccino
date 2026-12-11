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

export type EventType = SessionEvent['type']
export type EventOf<T extends EventType> = Extract<SessionEvent, { type: T }>

/**
 * mokaccino's own events, numbered in the same stream as moka's. The
 * conversation reader (phase 5) sends the same ones for a past session.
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

/** A turn is going on (running, or waiting for the user's approval or answer). */
export const inTurn = (status: string | undefined): boolean => status === 'running' || status === 'approval' || status === 'question'
/** Between turns: no turn going on, and none starting (moka may be gone: `stopped`, `crashed`). */
export const betweenTurns = (status: string | undefined): boolean => status === 'stopped' || status === 'idle' || status === 'crashed'
/** Busy, to the window: a turn going on, or moka starting for one. */
export const busyStatus = (status: string | undefined): boolean => status === 'starting' || inTurn(status)

export interface Numbered {
  seq: number
  /** When the core received it (ms since the epoch). */
  at: number
  event: SessionEvent
}

/** What a running turn is doing: thinking, writing its reply, running a tool, or compacting. */
export type Activity = { doing: 'thinking' | 'writing' | 'compacting' } | { doing: 'tool'; tool: string }

/** What can be chosen for a session (`moka list <what> --json`). */
export const CHOICE_KINDS = ['servers', 'models', 'roles', 'sandboxes'] as const
export type ChoiceKind = (typeof CHOICE_KINDS)[number]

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
  /** A role's color, `#rrggbb`, read from its file by mokaccino (moka's palette names are left out). */
  color?: string
}

/** An answer to one of the agent's questions (`ask`). */
export type Answers = Record<string, Answer>

/**
 * A project: a folder on a host, `local` (this machine) or an ssh host
 * (FOUNDATIONAL_DECISIONS.md, "Remote projects over SSH"); the path belongs
 * to the host and is never resolved here.
 */
export interface Project {
  host: string
  path: string
}

/** A terminal (src/core/terminals.ts): a login shell in a project's folder. */
export interface TerminalInfo {
  id: string
  project: Project
  /** The sandbox it runs in (`moka shell`); none: on the host. */
  sandbox?: string
  /** Its exit code once it ended (null: killed by a signal, or it never started). */
  exit?: number | null
}

/**
 * A save refused: the file (or moka's config) is no longer what was read.
 * The same words in remote-start.py; the window knows the refusal by them.
 */
export const CHANGED_ON_DISK = 'changed on disk'

/** One string per project: its path, after `host:` when it is not local. */
export function projectKey(project: Project): string {
  return project.host === 'local' ? project.path : `${project.host}:${project.path}`
}

/** The host of a `projectKey` (a local one is an absolute path). */
export function hostOfKey(key: string): string {
  return key.startsWith('/') ? 'local' : key.slice(0, key.indexOf(':'))
}

/** Why a session left the list: deleted for good, or `away` (its host out of reach). */
export type RemovedWhy = 'deleted' | 'away'

/** A remote host, as the core reaches it: its sessions are listed once it is `ready`. */
export interface HostState {
  state: 'connecting' | 'ready' | 'unreachable'
  /** Why it is unreachable. */
  error?: string
}

/** Why a session needs the user: it waits for an approval or an answer, or its turn ended. */
export type Attention = 'approval' | 'question' | 'done' | 'failed'

/** The tones a call can play (`chime.ts` has their notes). */
export const TONES = ['rise', 'tap', 'fall', 'bell', 'arpeggio', 'soft', 'none'] as const
export type Tone = (typeof TONES)[number]

/**
 * The accent colors to choose from, as they come (each can be adjusted, and
 * `custom` is the user's own). The defaults are the user's picks (2026-12-06);
 * orange (once "coffee"; its value the user's, 2026-12-10) is the default.
 */
export const ACCENTS = {
  green: '#89ff57',
  teal: '#3fd4c0',
  blue: '#5aa9ff',
  violet: '#906bff',
  pink: '#da2b76',
  orange: '#ffaf24',
  custom: '#9ab8ff',
} as const
export type Accent = keyof typeof ACCENTS

/** The code highlighting themes to choose from (Shiki's names), all dark, with their labels. */
export const CODE_THEMES = {
  'vitesse-black': 'Vitesse Black',
  'github-dark': 'GitHub Dark',
  'one-dark-pro': 'One Dark Pro',
  'tokyo-night': 'Tokyo Night',
  'catppuccin-mocha': 'Catppuccin Mocha',
} as const
export type CodeTheme = keyof typeof CODE_THEMES

/**
 * A terminal's colors as they come (`terminalColors` changes any of them):
 * mokaccino's own (STYLE.md), as the 16 ANSI colors, its text and its
 * background. The cursor is the accent.
 */
export const TERMINAL_COLORS = {
  background: '#000000',
  foreground: '#f2f2f2',
  selection: '#f2f2f2',
  black: '#5c5c5c',
  red: '#ff5c33',
  green: '#89ff57',
  yellow: '#ffcc33',
  blue: '#4fb2ff',
  magenta: '#a56bff',
  cyan: '#3fe0c8',
  white: '#f2f2f2',
  brightBlack: '#8a8a8a',
  brightRed: '#ff7347',
  brightGreen: '#b4ff1f',
  brightYellow: '#ffe433',
  brightBlue: '#4dc8ff',
  brightMagenta: '#ff4f9a',
  brightCyan: '#3dffe6',
  brightWhite: '#ffffff',
} as const
export type TerminalColor = keyof typeof TERMINAL_COLORS

/** A terminal's colors with the user's changes. */
export function terminalColors(prefs: Pick<Prefs, 'terminalColors'>): Record<TerminalColor, string> {
  return { ...TERMINAL_COLORS, ...prefs.terminalColors }
}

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
  /** Sessions shown per project in the sidebar before "more…". */
  sidebarSessions: number
  /** Recent sessions on the home page (0: none). */
  recentSessions: number
  /**
   * An installed font's family for the interface, and for code (monospace);
   * empty (the default), or not installed: the bundled one (Ubuntu, Ubuntu
   * Mono).
   */
  fontUi: string
  fontMono: string
  /** A terminal's text all in bold (its font's bold face). */
  terminalBold: boolean
  /** The user's own colors for a terminal, `#rrggbb` (the others as `TERMINAL_COLORS`). */
  terminalColors: Partial<Record<TerminalColor, string>>
  /** The code highlighting theme. */
  codeTheme: CodeTheme
  /**
   * Text sizes, in px (Settings › Appearance): the chat (replies, your
   * messages, the composer), the trail (thoughts, tool lines, questions),
   * code in markdown, a file in a tab, a terminal, the sidebar and the project panel
   * (their text and rows, scaled together).
   */
  textSizes: TextSizes
  /**
   * The chat's column: `narrow` (860 px), `wide` (with the chat's width: 70 %
   * of it, 860 to 1280 px), or `full` (all of it).
   */
  chatWidth: 'narrow' | 'wide' | 'full'
  /** The lines between the window's panes (sidebar, project panel, strip, side-by-side groups): color, then width in px. */
  dividerColor: string
  dividerWidth: 1 | 2 | 3
  /** The background of the sidebar, the project panel and its strip (the chat stays black). */
  sideColor: string
  /** Which side the sidebar (projects and sessions) is on; the project panel (files, changes…) takes the other. */
  sidebarSide: 'left' | 'right'
  /** The file tree's delete goes to the system's trash (this machine only: a remote host has none). */
  deleteToTrash: boolean
  /** The file tree asks once more before deleting for good. */
  confirmPermanentDelete: boolean
  /** Asks before copying in from outside (paste, drop) more than `bringWarnMb`. */
  bringWarn: boolean
  /** In MB: what is big enough to ask first. */
  bringWarnMb: number
  /** Code's line height (a file in a tab, diffs, code blocks), in % of its text size. */
  codeLineHeight: number
}

/** The parts of the window whose text has its own size. */
export const TEXT_PARTS = ['chat', 'trail', 'code', 'file', 'terminal', 'sidebar', 'panel'] as const
export type TextPart = (typeof TEXT_PARTS)[number]
type TextSizes = Record<TextPart, number>
/** The text sizes' bounds, in px. */
export const TEXT_MIN = 10
export const TEXT_MAX = 28
/** Code's line height's bounds, in %. */
export const LINE_MIN = 100
export const LINE_MAX = 200

/** The settings before any change (`CONFIG_KEYS.md` lists them). */
export const DEFAULT_PREFS: Prefs = {
  notifications: true,
  sound: true,
  volume: 50,
  notify: { approval: true, question: true, done: true, failed: true },
  sounds: { approval: 'fall', question: 'fall', done: 'soft', failed: 'fall' },
  accent: 'orange',
  accentColors: {},
  sidebarSessions: 5,
  recentSessions: 6,
  fontUi: '',
  fontMono: '',
  terminalBold: false,
  terminalColors: {},
  codeTheme: 'github-dark',
  textSizes: { chat: 17, trail: 16, code: 16, file: 17, terminal: 17, sidebar: 16, panel: 16 },
  sidebarSide: 'right',
  chatWidth: 'wide',
  dividerColor: '#2a2a2a',
  dividerWidth: 1,
  sideColor: '#000000',
  deleteToTrash: true,
  confirmPermanentDelete: true,
  bringWarn: true,
  bringWarnMb: 100,
  codeLineHeight: 125,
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
  /** Its moka runs with moka's config as it was before a save in the settings: a restart applies it. */
  stale: boolean
  /** ISO dates. */
  created: string
  updated: string
  /** A sandbox setup session (its role and sandbox are fixed). */
  setup?: SetupInfo
}

/** A sandbox setup session (FOUNDATIONAL_DECISIONS.md): where it came from, and what its turns changed. */
export interface SetupInfo {
  /** The session it was started from: "Use it" sets the sandbox there. */
  origin?: string
  /** Started to change this sandbox (else to make a new one). */
  sandbox?: string
  /** The sandboxes its turns added, changed or removed, as they are now. */
  changes: SandboxChange[]
}

export interface SandboxChange {
  name: string
  /** Its file is gone. */
  removed?: boolean
  type?: string
  description?: string | null
  /** A container's image is built; null: no image (bubblewrap); undefined: unknown (moka does not load it). */
  built?: boolean | null
  /** Where its image is (or would be) built: `local`, or the setup session's ssh host. */
  host?: string
  /** What moka finds wrong in its file. */
  problems: string[]
}

/** moka's sandbox backends (`projects.SANDBOX_TYPES`). */
export const SANDBOX_TYPES = ['bubblewrap', 'podman', 'docker'] as const
export type SandboxType = (typeof SANDBOX_TYPES)[number]

/** A sandbox's name, as moka takes it (`projects.validate_name`). */
export const SANDBOX_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/** One sandbox file, as Settings › Sandboxes shows and edits it. */
export interface SandboxEntry {
  name: string
  /** `global`: `sandboxes/`, any project; `local`: one project's own (`projects/<key>/sandboxes/`). */
  scope: 'global' | 'local'
  /** A local sandbox's project folder in moka's config (`projects/<key>`). */
  project?: string
  type: SandboxType
  description: string
  network: boolean
  /** podman and docker: the image run (and built). */
  image: string
  /** podman and docker: what the image is built from, relative to the sandbox file. */
  dockerfile: string
  /** Runtime flags, one argument each, appended last. */
  run_args: string[]
  /** Told to the model while the sandbox is on. */
  instructions: string
  /** The keys the form does not show, kept as they are. */
  rest: Record<string, unknown>
  /**
   * The build file's text, when `dockerfile` is a file next to the sandbox
   * file (the form edits it); undefined: no such file (yet).
   */
  build?: string
}

/** A sandbox file as it is on disk, beside what the form edits. */
export interface SandboxFile {
  /** Relative to moka's config folder. */
  file: string
  /** The whole text, comments included. */
  text: string
  /** A local sandbox's project, as moka recorded it (`project.toml`'s `path`). Keyed by `file`. */
  projectPath?: string
  /** The build file, relative to moka's config folder (or absolute, outside it). */
  buildFile?: string
}

/** What one machine (this one, or a remote host) says about the sandboxes. */
export interface SandboxMachine {
  /** The backends installed there. */
  backends: Record<SandboxType, boolean>
  /** Each sandbox's image, by name: built (true), missing (false), none to build (null). */
  images: Record<string, boolean | null>
  /** Where moka's config is there. */
  folder?: string
  /** It could not be asked. */
  error?: string
}

/** moka's server types (its `providers.REGISTRY`), as the form offers them. */
export const SERVER_TYPES = [
  { type: 'deepseek', label: 'DeepSeek', fixedUrl: 'https://api.deepseek.com' },
  { type: 'openrouter', label: 'OpenRouter', fixedUrl: 'https://openrouter.ai/api/v1' },
  { type: 'llamacpp', label: 'llama.cpp', defaultUrl: 'http://localhost:8080/v1' },
  { type: 'openai-compatible', label: 'OpenAI-compatible' },
] as const satisfies readonly { type: string; label: string; fixedUrl?: string; defaultUrl?: string }[]

export type ServerType = (typeof SERVER_TYPES)[number]['type']

/** One `[servers.<name>]` table, as the form edits it. */
export interface ServerEntry {
  name: string
  type: ServerType
  /** The server's address; none for a type with a fixed one. */
  base_url?: string
  /** `$NAME` (an environment variable) or the key itself. */
  api_key?: string
  /** OpenRouter: the models offered, and the providers tried, in order (only these). */
  models?: string[]
  providers?: string[]
  /** The keys the form does not show (timeout, retries, providers_by_model…), kept as they are. */
  rest: Record<string, unknown>
}

/** A problem `moka check` found: `file` relative to the config folder, null when none is to blame. */
export interface ConfigProblem {
  file: string | null
  message: string
}

/** A tool's setting in a role: hidden from the model, confirmed first, or run at once. */
export type ToolLevel = 'no' | 'ask' | 'yes'

/** moka's built-in tools (`registered_tool_names`), in its order. */
export const ROLE_TOOLS = [
  { name: 'read', label: 'Read files' },
  { name: 'write', label: 'Write files' },
  { name: 'edit', label: 'Edit files' },
  { name: 'bash', label: 'Run commands' },
  { name: 'ask', label: 'Ask you questions' },
] as const

/**
 * One role file, as the form edits it: global (`roles/<name>.toml`), or a
 * project's own (`projects/<key>/roles/<name>.toml`), which moka takes over
 * a global one of the same name in that project.
 */
export interface RoleEntry {
  name: string
  /** `local`: one project's own; absent: global. */
  scope?: 'local'
  /** A local role's project folder in moka's config (`projects/<key>`). */
  project?: string
  description: string
  prompt: string
  /** A palette name or `#rrggbb`; empty: none. */
  color: string
  require_sandbox: boolean
  preserve_thinking: boolean
  /** Seconds a command may run; 0 or less: no limit. */
  tool_timeout: number
  tools: Record<string, ToolLevel>
  /** MCP servers (from mcp.toml): every tool of a server shares its level. */
  mcps: Record<string, ToolLevel>
  /** `[bash.rules]`: commands that ask first, and that are refused (globs). */
  bash_ask: string[]
  bash_deny: string[]
  rest: Record<string, unknown>
}

/** moka's defaults for a role's technical settings. */
export const ROLE_DEFAULTS = { preserve_thinking: true, tool_timeout: 300 } as const

/** The `context.toml` keys mokaccino shows, with moka's defaults (its `_CONTEXT_SPEC`). */
export const CONTEXT_KEYS = {
  agents_md: true,
  max_files: 500,
  max_depth: 4,
  ignore_gitignore: false,
  ignore_dotfiles: false,
  max_image_mb: 5,
  compact_at: 0.8,
  compact_stop_at: 0.85,
  compact_keep: 0.1,
  compact_filter_thoughts: true,
  compact_filter_tool_calls: true,
} as const

export type ContextValues = { -readonly [Key in keyof typeof CONTEXT_KEYS]: (typeof CONTEXT_KEYS)[Key] extends boolean ? boolean : number }

/** One `[servers.<name>]` of `mcp.toml`. */
export interface McpEntry {
  name: string
  type: 'stdio' | 'http'
  /** stdio: the command, its arguments, its environment. */
  command?: string
  args?: string[]
  env?: Record<string, string>
  /** http: the address and headers. */
  url?: string
  headers?: Record<string, string>
  tool_timeout?: number
  rest: Record<string, unknown>
}

// The workspace: a project's files, read (src/core/project-files.ts).

/** One entry of a folder: a folder or anything else (a file, a link to one). */
export interface DirEntry {
  name: string
  dir: boolean
}

/**
 * A file operation from the file tree (FOUNDATIONAL_DECISIONS.md, "The
 * workspace", changed 2026-12-10). Paths are relative to the project and
 * never leave it; nothing is ever overwritten. Each answers the path it
 * made (`delete`: the path removed).
 */
export type FileChange =
  /** A new empty file, or folder. */
  | { op: 'create'; path: string; dir: boolean }
  /** Rename, or move to another folder: `to` is the new path whole. */
  | { op: 'move'; from: string; to: string }
  /** A copy into the folder `into` ('' the project), under a free name ("name copy"). */
  | { op: 'copy'; from: string; into: string }
  /** A new file from outside (a pasted screenshot, a file dropped): its bytes (base64), in `into` under a free name. */
  | { op: 'add'; into: string; name: string; data: string }
  /** To the trash with `trash` (this machine only), else for good. */
  | { op: 'delete'; path: string; trash?: boolean }
  /**
   * A file's new content (an editor's save), its bytes (base64), written in
   * place. `base`: the SHA-256 (hex) of the bytes it was edited from; when
   * the file no longer has them (the agent changed it), nothing is written
   * and it fails with "changed on disk". None: written whatever it holds.
   */
  | { op: 'save'; path: string; data: string; base?: string }

/** A file's size and, unless it is over the limit, its bytes (base64). */
export interface FileBytes {
  size: number
  data?: string
}

/** A changed file, as git status says: one letter for what changed. */
export interface GitFile {
  path: string
  /** M modified, A added, D deleted, R renamed, ? untracked, U conflicted. */
  status: 'M' | 'A' | 'D' | 'R' | '?' | 'U'
  /** A rename's old path. */
  from?: string
}

/** The repository's state; null when the project is not in one. */
export interface GitState {
  /** The branch, or null when detached. */
  branch: string | null
  /** Commits ahead of and behind its upstream (0 without one). */
  ahead: number
  behind: number
  files: GitFile[]
  /** What `.gitignore` leaves out: files, and folders ending with `/`. */
  ignored: string[]
}
