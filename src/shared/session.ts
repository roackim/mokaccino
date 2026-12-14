/**
 * What the core tells the window about its sessions and projects (no Node
 * types: the window reads them too): settings, status, choices, images,
 * hosts, attention.
 */

import type { Answer, SessionEvent, TurnOutcome } from './protocol'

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
  /** Its background commands still running. */
  background: number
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
