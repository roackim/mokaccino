/**
 * The window's door, as a contract: each channel the window invokes (what
 * it sends, what it gets) and each one main pushes (what comes). Main
 * routes by it and the preload calls by it, so a name, an argument or a
 * result cannot drift between them. Main still checks every argument:
 * they come from the window.
 */
import type { ConfigProblem, MokaConfig, MokaParts, MokaStatus, OldImage, SandboxMachine } from './config'
import type { Prefs, Tone } from './prefs'
import type { Answers, Attention, Choices, ChoiceKind, HostState, Numbered, PastedImage, Project, RemovedWhy, SessionInfo, Settings } from './session'
import type { ChangedFile, CommitInfo, CommitPage, DirEntry, FileBytes, FileChange, GitState, SandboxAction, SandboxRun, TerminalInfo } from './workspace'

/**
 * Where the workspace reads and writes: a project of the sidebar, a session
 * (its id), or `MOKA_FILES`.
 */
export type Place = string | Project

/** mokaccino's moka config folder, as a place: the sandboxes' files open from it as file tabs (`sandboxes/gpu.toml`). */
export const MOKA_FILES = 'moka:config'

/** A place's key: a project's `projectKey`, else the string itself. */
export const placeKey = (place: Place): string =>
  typeof place === 'string' ? place : place.host === 'local' ? place.path : `${place.host}:${place.path}`

/** A setting changed between turns: a value, or null to let moka choose. */
export type SettingsChange = Partial<Record<keyof Settings, string | null>>

/** The first-run state of mokaccino's moka config folder. */
export interface MokaSetupState {
  state: 'ready' | 'offer' | 'fresh'
  source: string
  folder: string
}

/** The channels the window invokes: what it sends, what comes back. */
export interface Invokes {
  'core:list': () => SessionInfo[]
  'core:projects': () => Project[]
  'core:openProject': (path: string) => Project
  'core:removeProject': (project: Project) => void
  'core:deleteProject': (project: Project) => void
  'core:create': (project: Project) => SessionInfo
  'core:sshHosts': () => string[]
  'core:hosts': () => Record<string, HostState>
  'core:folders': (host: string, path: string) => { path: string; folders: string[] }
  'core:addRemote': (host: string, path: string) => Project
  'core:reach': (host: string) => void
  'core:setup': (from: Place, sandbox?: string) => SessionInfo
  'core:reset': (id: string) => void
  'core:rename': (id: string, title: string) => void
  'core:edit': (id: string, message: string, text: string, images: PastedImage[]) => void
  'core:redo': (id: string, call: string) => void
  'core:compact': (id: string) => void
  'core:files': (where: Place) => string[]
  'core:entries': (where: Place, path: string) => DirEntry[]
  'core:bytes': (where: Place, path: string) => FileBytes
  'core:change': (where: Place, change: FileChange) => string
  'core:bring': (where: Place, into: string, paths: string[]) => { path: string; dir: boolean }[]
  'core:git': (where: Place) => GitState | null
  'core:projectSandbox': (where: Place) => string | null
  'core:setProjectSandbox': (where: Place, sandbox: string | null) => void
  'core:sandboxStatus': (where: Place) => SandboxRun[]
  'core:sandboxAct': (where: Place, sandbox: string, action: SandboxAction) => void
  'core:history': (where: Place, skip: number, limit: number, all: boolean) => CommitPage | null
  'core:commit': (where: Place, hash: string) => CommitInfo | null
  'core:comparison': (where: Place, base: string | null, compared: string) => ChangedFile[] | null
  'core:compared': (where: Place, base: string | null, compared: string, path: string, from?: string) => string | null
  'core:choices': (where: Place, what: ChoiceKind) => Choices
  'core:configure': (id: string, change: SettingsChange) => void
  'core:restart': (id: string) => void
  'core:since': (id: string, after: number) => Numbered[]
  'core:prompt': (id: string, text: string, images: PastedImage[]) => void
  'core:stop': (id: string) => void
  'core:kill': (id: string, call: string) => void
  'core:approve': (id: string, call: string) => void
  'core:deny': (id: string, call: string, reason: string) => void
  'core:answer': (id: string, answers: Answers | null) => void
  'core:delete': (id: string) => void
  'core:view': (id: string | null) => void
  'files:size': (paths: string[], limit: number) => number
  'moka:setup': () => MokaSetupState
  'moka:config': () => MokaConfig
  'moka:save': (part: keyof MokaParts, value: MokaParts[keyof MokaParts], base?: string) => { problems: ConfigProblem[]; part: MokaParts[keyof MokaParts] }
  'moka:machine': (host: string) => SandboxMachine
  'moka:prune': (host: string, sandbox: string | null, dry: boolean) => { images: OldImage[]; removed: string[] }
  'moka:project': (path: string, host: string, make: boolean) => string
  'moka:status': (fresh: boolean) => MokaStatus
  'moka:choose': (how: 'import' | 'fresh') => void
  'app:log': (where: string, what: string) => void
  'app:prefs': () => Prefs
  'app:setPrefs': (change: Partial<Prefs>) => Prefs
  'app:zoom': () => number
  'app:copy': (text: string) => void
  'app:openPort': (address: string) => void
  'app:paste': () => void
  'app:reveal': (path: string) => void
  'app:unsaved': (count: number) => void
  'terminal:open': (project: Project, cols: number, rows: number, sandbox?: string) => string
  'terminal:write': (id: string, data: string) => void
  'terminal:resize': (id: string, cols: number, rows: number) => void
  'terminal:close': (id: string) => void
  'terminal:replay': (id: string) => { data: Uint8Array; exit?: number | null }
  'terminal:list': () => TerminalInfo[]
}

export type Channel = keyof Invokes
/** What a channel gives back (main may answer with a promise of it). */
export type Reply<C extends Channel> = Awaited<ReturnType<Invokes[C]>>

/** The channels main pushes to the window, and what each carries. */
export interface Pushes {
  'core:event': [id: string, numbered: Numbered]
  'core:session': [info: SessionInfo]
  'core:projects': [projects: Project[]]
  'core:removed': [id: string, why: RemovedWhy]
  'core:hosts': [hosts: Record<string, HostState>]
  'terminal:data': [id: string, data: Uint8Array]
  'terminal:exit': [id: string, code: number | null]
  'moka:changed': []
  'app:prefs': [prefs: Prefs]
  'app:show': [id: string]
  'app:closeTab': []
  'app:chime': [why: Attention, tone: Tone, volume: number]
}

