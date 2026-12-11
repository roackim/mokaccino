/**
 * The window's only door to the rest of the app. It stays narrow: each entry
 * is one intent or one subscription, checked again by the core.
 */
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { Answers, Attention, ChoiceKind, PastedImage, Prefs, Tone, Choices, Numbered, Project, RemovedWhy, SessionInfo, Settings, ConfigProblem, ContextValues, McpEntry, RoleEntry, ServerEntry, HostState, SandboxEntry, SandboxFile, SandboxMachine } from '../core/events'
import type { DirEntry, FileBytes, FileChange, GitState, TerminalInfo } from '../core/events'

/** Where the workspace reads and writes: a project of the sidebar, or a session (its id). */
type Place = string | Project

/** The parts of moka's config the settings edit, as saved. */
export interface MokaParts {
  servers: ServerEntry[]
  roles: RoleEntry[]
  context: ContextValues
  mcp: McpEntry[]
  sandboxes: SandboxEntry[]
}

export interface MokaStatus {
  /**
   * The servers of moka's config: `reachable` when it answers with at least one model; else why
   * (`cannot connect`, `HTTP 401 (check the API key)`, `lists no models`).
   */
  servers: { name: string; reachable: boolean; models: number; error?: string }[]
  /** Every model moka lists, by server; `default`: moka's default. */
  models: { server: string; name: string; default?: boolean }[]
  /** When this was asked (ISO). */
  checked: string
  /** `moka list servers` itself failed: its last word. */
  failure?: string
  problems: number
  /** servers.toml is not valid TOML. */
  unread: boolean
}

export interface MokaConfig {
  folder: string
  servers: ServerEntry[]
  roles: RoleEntry[]
  context: { values: ContextValues; rest: Record<string, unknown> }
  mcp: McpEntry[]
  sandboxes: SandboxEntry[]
  /** Each sandbox's file as it is on disk, by name. */
  sandboxFiles: Record<string, SandboxFile>
  unread: string[]
  problems: ConfigProblem[]
}

type Unsubscribe = () => void

function subscribe<A extends unknown[]>(channel: string, listener: (...args: A) => void): Unsubscribe {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...(args as A))
  ipcRenderer.on(channel, wrapped)
  return () => void ipcRenderer.off(channel, wrapped)
}

const api = {
  sessions: (): Promise<SessionInfo[]> => ipcRenderer.invoke('core:list'),
  projects: (): Promise<Project[]> => ipcRenderer.invoke('core:projects'),
  /** Asks for a folder and adds it to the sidebar; null when none was picked. */
  /** Adds a folder of this machine (`~/…` or absolute, resolved) as a project. */
  openProject: (path: string): Promise<Project> => ipcRenderer.invoke('core:openProject', path),
  removeProject: (project: Project): Promise<void> => ipcRenderer.invoke('core:removeProject', project.path, project.host),
  /** Deletes a project's sessions for good and removes it from the sidebar (its folder stays). */
  deleteProject: (project: Project): Promise<void> => ipcRenderer.invoke('core:deleteProject', project.path, project.host),
  /** A new session in a project; moka starts on its first message. */
  create: (project: Project): Promise<SessionInfo> => ipcRenderer.invoke('core:create', project.path, project.host),
  /** The hosts the user's `~/.ssh/config` names (suggestions). */
  sshHosts: (): Promise<string[]> => ipcRenderer.invoke('core:sshHosts'),
  /** Each remote host of a project, and how it is reached. */
  hosts: (): Promise<Record<string, HostState>> => ipcRenderer.invoke('core:hosts'),
  /** The folders in a folder of `host` (`~`: its home), resolved; reaches it (installs moka there once). */
  folders: (host: string, path = '~'): Promise<{ path: string; folders: string[] }> =>
    ipcRenderer.invoke('core:folders', host, path),
  /** Adds a folder of `host` as a project; resolves once the host is reached. */
  addRemote: (host: string, path: string): Promise<Project> => ipcRenderer.invoke('core:addRemote', host, path),
  /** Reaches an unreachable host again (its sessions come back). */
  reach: (host: string): Promise<void> => ipcRenderer.invoke('core:reach', host),
  onHosts: (listener: (hosts: Record<string, HostState>) => void): Unsubscribe => subscribe('core:hosts', listener),
  /** A sandbox setup session, from session `from` (to change `sandbox`, else a new one). */
  /** A sandbox setup session from a session (its id), or from a project with none. */
  setup: (from: string | Project, sandbox?: string): Promise<SessionInfo> => ipcRenderer.invoke('core:setup', from, sandbox),
  /** Sets sandbox `name` in the session setup session `id` came from; returns that session's id. */
  useSandbox: (id: string, name: string): Promise<string> => ipcRenderer.invoke('core:useSandbox', id, name),
  /** Renames a session; an empty title goes back to the first message. */
  rename: (id: string, title: string): Promise<void> => ipcRenderer.invoke('core:rename', id, title),
  /** Sends `text` in place of the user's message `message`; what followed it goes (between turns). */
  edit: (id: string, message: string, text: string, images: PastedImage[] = []): Promise<void> =>
    ipcRenderer.invoke('core:edit', id, message, text, images),
  /** Asks the form of the ask call `call` again; its answer and what followed go (between turns). */
  redo: (id: string, call: string): Promise<void> => ipcRenderer.invoke('core:redo', id, call),
  /** Compacts the conversation now, between turns. */
  compact: (id: string): Promise<void> => ipcRenderer.invoke('core:compact', id),
  /** The project's files and folders for the `@` picker and Ctrl+E (folders end with `/`); starts moka if needed. */
  files: (where: Place): Promise<string[]> => ipcRenderer.invoke('core:files', where),
  /** A folder of the session's project ('' the project): its entries, folders first. Read only. */
  entries: (where: Place, path: string): Promise<DirEntry[]> => ipcRenderer.invoke('core:entries', where, path),
  /** A file of the session's project: its size and bytes (base64), unless too big. Read only. */
  bytes: (where: Place, path: string): Promise<FileBytes> => ipcRenderer.invoke('core:bytes', where, path),
  /** A file operation from the file tree (never outside the project, nothing overwritten): the path it made. */
  change: (where: Place, change: FileChange): Promise<string> => ipcRenderer.invoke('core:change', where, change),
  /** Files or folders of this machine (full paths) copied into the project's folder `into`: what was made. */
  bring: (where: Place, into: string, paths: string[]): Promise<{ path: string; dir: boolean }[]> => ipcRenderer.invoke('core:bring', where, into, paths),
  /** The size of files or folders of this machine (full paths), counted until past `limit`. */
  sizeUpTo: (paths: string[], limit: number): Promise<number> => ipcRenderer.invoke('files:size', paths, limit),
  /** A pasted or dropped file's full path on this machine; '' when it has none (a screenshot). */
  pathOf: (file: File): string => webUtils.getPathForFile(file),
  /** The project's repository (branch, changed and ignored files); null when it is not in one. */
  git: (where: Place): Promise<GitState | null> => ipcRenderer.invoke('core:git', where),
  /** A project's sandbox: where mokaccino's git runs and its new chats start; null: none. */
  projectSandbox: (where: Place): Promise<string | null> => ipcRenderer.invoke('core:projectSandbox', where),
  setProjectSandbox: (where: Place, sandbox: string | null): Promise<void> => ipcRenderer.invoke('core:setProjectSandbox', where, sandbox),
  /** One file against the last commit, a unified diff ("" untracked or unchanged; null: no repository or commit). */
  diff: (where: Place, path: string): Promise<string | null> => ipcRenderer.invoke('core:diff', where, path),
  /** What moka offers for the session: servers, models, roles (modes) or sandboxes. */
  choices: (where: Place, what: ChoiceKind): Promise<Choices> => ipcRenderer.invoke('core:choices', where, what),
  /** Changes settings between turns; a running moka restarts with them. */
  configure: (id: string, change: Partial<Record<keyof Settings, string | null>>): Promise<void> =>
    ipcRenderer.invoke('core:configure', id, change),
  /** Restarts the session's moka between turns, so it reads moka's config again; the conversation goes on. */
  restart: (id: string): Promise<void> => ipcRenderer.invoke('core:restart', id),
  /**
   * mokaccino's own moka config folder: `offer` while the user's own moka
   * config waits to be imported or not (no moka starts until then).
   */
  mokaSetup: (): Promise<{ state: 'ready' | 'offer' | 'fresh'; source: string; folder: string }> =>
    ipcRenderer.invoke('moka:setup'),
  /**
   * mokaccino's moka config, as the forms show it, and what `moka check`
   * finds. `unread`: files that are not valid TOML (left out).
   */
  mokaConfig: (): Promise<MokaConfig> => ipcRenderer.invoke('moka:config'),
  /** Writes one part (the previous files kept as `.bak`), then checks the config with moka. */
  /**
   * Saves a part of moka's config. `base`: the part as read (JSON); refused
   * ("changed on disk") when the files say otherwise now. Gives the part as
   * now on disk.
   */
  saveMoka: <Part extends keyof MokaParts>(part: Part, value: MokaParts[Part], base?: string): Promise<{ problems: ConfigProblem[]; part: MokaParts[Part] }> =>
    ipcRenderer.invoke('moka:save', part, value, base),
  /** A failure of the window's own, to mokaccino's log (`where`: which part). */
  log: (where: string, what: string): Promise<void> => ipcRenderer.invoke('app:log', where, what),
  /** moka's config changed on disk (a save, an agent, a hand edit). */
  onMokaChanged: (listener: () => void): Unsubscribe => subscribe('moka:changed', listener),
  /** What a machine (`local`, or a remote host: reached first) says about the sandboxes: backends, images. */
  sandboxMachine: (host: string): Promise<SandboxMachine> => ipcRenderer.invoke('moka:machine', host),
  /** A project's folder in moka's config (`projects/<key>`): its key. `make`: made when missing. */
  mokaProject: (path: string, host: string, make = false): Promise<string> => ipcRenderer.invoke('moka:project', path, host, make),
  /** Whether moka can run: its servers, the models it reaches, why a server gives none, the config's problems. `fresh`: asked again now. */
  mokaStatus: (fresh = false): Promise<MokaStatus> => ipcRenderer.invoke('moka:status', fresh),
  /** Imports the user's moka config into mokaccino's folder, or starts from moka's defaults. */
  mokaChoose: (how: 'import' | 'fresh'): Promise<void> => ipcRenderer.invoke('moka:choose', how),
  /** The session's events numbered above `after`. */
  since: (id: string, after: number): Promise<Numbered[]> => ipcRenderer.invoke('core:since', id, after),
  /** Sends a message: starts a turn, or steers the running one. */
  /** `images`: pasted ones; each goes where its `[image #n]` marker is in the text. */
  prompt: (id: string, text: string, images: PastedImage[] = []): Promise<void> =>
    ipcRenderer.invoke('core:prompt', id, text, images),
  stop: (id: string): Promise<void> => ipcRenderer.invoke('core:stop', id),
  /** Approves the tool call `call`, which waits for approval. */
  approve: (id: string, call: string): Promise<void> => ipcRenderer.invoke('core:approve', id, call),
  /** Denies it; `reason` reaches the model. */
  deny: (id: string, call: string, reason: string): Promise<void> =>
    ipcRenderer.invoke('core:deny', id, call, reason),
  /** Answers the waiting questions by question id; null dismisses them. */
  answer: (id: string, answers: Answers | null): Promise<void> => ipcRenderer.invoke('core:answer', id, answers),
  onEvent: (listener: (id: string, numbered: Numbered) => void): Unsubscribe =>
    subscribe('core:event', listener),
  /** A session was created or changed. */
  onSession: (listener: (info: SessionInfo) => void): Unsubscribe => subscribe('core:session', listener),
  onProjects: (listener: (projects: Project[]) => void): Unsubscribe => subscribe('core:projects', listener),
  /** A session was deleted. */
  /** A session left the list: deleted, or `away` (its host out of reach; back when it answers). */
  onRemoved: (listener: (id: string, why: RemovedWhy) => void): Unsubscribe => subscribe('core:removed', listener),
  /** Deletes a session for good (its moka stops; its files go). */
  remove: (id: string): Promise<void> => ipcRenderer.invoke('core:delete', id),
  /** The session on screen in the focused window, or null: it needs no calling. */
  view: (id: string | null): Promise<void> => ipcRenderer.invoke('core:view', id),
  /** A notification was clicked: show this session. */
  onShow: (listener: (id: string) => void): Unsubscribe => subscribe('app:show', listener),
  /** Ctrl+W: close the tab on screen (the main process keeps it from closing the window). */
  onCloseTab: (listener: () => void): Unsubscribe => subscribe('app:closeTab', listener),
  /** A call went out for `why`: its `tone` at `volume` (0–100), if it outranks what rings. */
  onChime: (listener: (why: Attention, tone: Tone, volume: number) => void): Unsubscribe =>
    subscribe('app:chime', listener),
  /** mokaccino's own settings. */
  prefs: (): Promise<Prefs> => ipcRenderer.invoke('app:prefs'),
  /** Changes some of them (`notify` merged); the result is the new settings. */
  setPrefs: (change: Partial<Prefs>): Promise<Prefs> => ipcRenderer.invoke('app:setPrefs', change),
  /** The settings changed. */
  onPrefs: (listener: (prefs: Prefs) => void): Unsubscribe => subscribe('app:prefs', listener),
  /** The window's zoom, in percent. */
  zoom: (): Promise<number> => ipcRenderer.invoke('app:zoom'),
  /** Puts text on the clipboard. */
  copy: (text: string): Promise<void> => ipcRenderer.invoke('app:copy', text),
  /** Pastes as the Edit menu does: the focused element gets a paste event with the clipboard's content. */
  paste: (): Promise<void> => ipcRenderer.invoke('app:paste'),
  /** Opens a local project's folder in the file manager. */
  reveal: (path: string): Promise<void> => ipcRenderer.invoke('app:reveal', path),
  /** How many files have unsaved changes: the window asks before closing over them. */
  setUnsaved: (count: number): Promise<void> => ipcRenderer.invoke('app:unsaved', count),
  /** Opens a terminal (a login shell) in `project`'s folder, `cols` x `rows`, in `sandbox` if given; resolves with its id. */
  openTerminal: (project: Project, cols: number, rows: number, sandbox?: string): Promise<string> =>
    ipcRenderer.invoke('terminal:open', project, cols, rows, sandbox),
  /** Bytes typed into a terminal. */
  writeTerminal: (id: string, data: string): Promise<void> => ipcRenderer.invoke('terminal:write', id, data),
  resizeTerminal: (id: string, cols: number, rows: number): Promise<void> =>
    ipcRenderer.invoke('terminal:resize', id, cols, rows),
  /** Closes a terminal: its shell and jobs get a hangup. */
  closeTerminal: (id: string): Promise<void> => ipcRenderer.invoke('terminal:close', id),
  /** What a terminal showed so far (a window that reloads), and its exit code if it ended. */
  replayTerminal: (id: string): Promise<{ data: Uint8Array; exit?: number | null }> => ipcRenderer.invoke('terminal:replay', id),
  /** The terminals that run (or ended, not closed yet). */
  terminals: (): Promise<TerminalInfo[]> => ipcRenderer.invoke('terminal:list'),
  onTerminalData: (listener: (id: string, data: Uint8Array) => void): Unsubscribe => subscribe('terminal:data', listener),
  onTerminalExit: (listener: (id: string, code: number | null) => void): Unsubscribe => subscribe('terminal:exit', listener),
}

export type MokaccinoApi = typeof api

contextBridge.exposeInMainWorld('mokaccino', api)
