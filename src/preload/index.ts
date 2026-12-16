/**
 * The window's only door to the rest of the app. It stays narrow: each entry
 * is one intent or one subscription, checked again by the core.
 */
import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type {
  Answers,
  Attention,
  Channel,
  ChoiceKind,
  Choices,
  ConfigProblem,
  DirEntry,
  FileBytes,
  FileChange,
  GitState,
  ChangedFile,
  CommitInfo,
  CommitPage,
  HostState,
  Invokes,
  MokaConfig,
  MokaParts,
  MokaSetupState,
  MokaStatus,
  Numbered,
  PastedImage,
  Place,
  Prefs,
  Project,
  Pushes,
  RemovedWhy,
  Reply,
  OldImage,
  SandboxMachine,
  SandboxAction,
  SandboxRun,
  SessionInfo,
  SettingsChange,
  TerminalInfo,
  Tone,
} from '../shared'

type Unsubscribe = () => void

/** Invokes `channel` of the contract (shared/ipc.ts): its arguments and its reply typed by it. */
const invoke = <C extends Channel>(channel: C, ...args: Parameters<Invokes[C]>): Promise<Reply<C>> =>
  ipcRenderer.invoke(channel, ...args) as Promise<Reply<C>>

function subscribe<C extends keyof Pushes>(channel: C, listener: (...args: Pushes[C]) => void): Unsubscribe {
  const wrapped = (_event: IpcRendererEvent, ...args: unknown[]) => listener(...(args as Pushes[C]))
  ipcRenderer.on(channel, wrapped)
  return () => void ipcRenderer.off(channel, wrapped)
}

const api = {
  sessions: (): Promise<SessionInfo[]> => invoke('core:list'),
  projects: (): Promise<Project[]> => invoke('core:projects'),
  /** Adds a folder of this machine (`~/…` or absolute, resolved) as a project. */
  openProject: (path: string): Promise<Project> => invoke('core:openProject', path),
  removeProject: (project: Project): Promise<void> => invoke('core:removeProject', project),
  /** Deletes a project's sessions for good and removes it from the sidebar (its folder stays). */
  deleteProject: (project: Project): Promise<void> => invoke('core:deleteProject', project),
  /** A new session in a project; moka starts on its first message. */
  create: (project: Project): Promise<SessionInfo> => invoke('core:create', project),
  /** The hosts the user's `~/.ssh/config` names (suggestions). */
  sshHosts: (): Promise<string[]> => invoke('core:sshHosts'),
  /** Each remote host of a project, and how it is reached. */
  hosts: (): Promise<Record<string, HostState>> => invoke('core:hosts'),
  /** The folders in a folder of `host` (`~`: its home), resolved; reaches it (installs moka there once). */
  folders: (host: string, path = '~'): Promise<{ path: string; folders: string[] }> =>
    invoke('core:folders', host, path),
  /** Adds a folder of `host` as a project; resolves once the host is reached. */
  addRemote: (host: string, path: string): Promise<Project> => invoke('core:addRemote', host, path),
  /** Reaches an unreachable host again (its sessions come back). */
  reach: (host: string): Promise<void> => invoke('core:reach', host),
  onHosts: (listener: (hosts: Record<string, HostState>) => void): Unsubscribe => subscribe('core:hosts', listener),
  /** A sandbox setup session from a session (its id), or from a project with none. */
  setup: (from: string | Project, sandbox?: string): Promise<SessionInfo> => invoke('core:setup', from, sandbox),
  /** Starts the conversation over (between turns): the same settings, nothing said yet. */
  reset: (id: string): Promise<void> => invoke('core:reset', id),
  /** Renames a session; an empty title goes back to "Chat #n". */
  rename: (id: string, title: string): Promise<void> => invoke('core:rename', id, title),
  /** Sends `text` in place of the user's message `message`; what followed it goes (between turns). */
  edit: (id: string, message: string, text: string, images: PastedImage[] = []): Promise<void> =>
    invoke('core:edit', id, message, text, images),
  /** Asks the form of the ask call `call` again; its answer and what followed go (between turns). */
  redo: (id: string, call: string): Promise<void> => invoke('core:redo', id, call),
  /** Compacts the conversation now, between turns. */
  compact: (id: string): Promise<void> => invoke('core:compact', id),
  /** The project's files and folders for the `@` picker and Ctrl+E (folders end with `/`); starts moka if needed. */
  files: (where: Place): Promise<string[]> => invoke('core:files', where),
  /** A folder of the session's project ('' the project): its entries, folders first. Read only. */
  entries: (where: Place, path: string): Promise<DirEntry[]> => invoke('core:entries', where, path),
  /** A file of the session's project: its size and bytes (base64), unless too big. Read only. */
  bytes: (where: Place, path: string): Promise<FileBytes> => invoke('core:bytes', where, path),
  /** A file operation from the file tree (never outside the project, nothing overwritten): the path it made. */
  change: (where: Place, change: FileChange): Promise<string> => invoke('core:change', where, change),
  /** Files or folders of this machine (full paths) copied into the project's folder `into`: what was made. */
  bring: (where: Place, into: string, paths: string[]): Promise<{ path: string; dir: boolean }[]> => invoke('core:bring', where, into, paths),
  /** The size of files or folders of this machine (full paths), counted until past `limit`. */
  sizeUpTo: (paths: string[], limit: number): Promise<number> => invoke('files:size', paths, limit),
  /** A pasted or dropped file's full path on this machine; '' when it has none (a screenshot). */
  pathOf: (file: File): string => webUtils.getPathForFile(file),
  /** The project's repository (branch, changed and ignored files); null when it is not in one. */
  git: (where: Place): Promise<GitState | null> => invoke('core:git', where),
  /** A project's sandbox: where its new chats start and its terminals open; null: none. */
  projectSandbox: (where: Place): Promise<string | null> => invoke('core:projectSandbox', where),
  setProjectSandbox: (where: Place, sandbox: string | null): Promise<void> => invoke('core:setProjectSandbox', where, sandbox),
  sandboxStatus: (where: Place): Promise<SandboxRun[]> => invoke('core:sandboxStatus', where),
  sandboxAct: (where: Place, sandbox: string, action: SandboxAction): Promise<void> => invoke('core:sandboxAct', where, sandbox, action),
  /** A page of the history, newest first: every local branch and tag (`all`), else HEAD's line; null: no repository or commit. */
  history: (where: Place, skip: number, limit: number, all: boolean): Promise<CommitPage | null> => invoke('core:history', where, skip, limit, all),
  /** One commit, its whole message; null: no such commit. */
  commit: (where: Place, hash: string): Promise<CommitInfo | null> => invoke('core:commit', where, hash),
  /** The files changed from `base` to `compared` (a hash, HEAD, or WORKTREE; `base` null: a first commit alone). */
  comparison: (where: Place, base: string | null, compared: string): Promise<ChangedFile[] | null> => invoke('core:comparison', where, base, compared),
  /** One file's diff from `base` to `compared` (a rename: its old path, `from`). */
  compared: (where: Place, base: string | null, compared: string, path: string, from?: string): Promise<string | null> =>
    invoke('core:compared', where, base, compared, path, from),
  /** What moka offers for the session: servers, models, roles (modes) or sandboxes. */
  choices: (where: Place, what: ChoiceKind): Promise<Choices> => invoke('core:choices', where, what),
  /** Changes settings between turns; a running moka restarts with them. */
  configure: (id: string, change: SettingsChange): Promise<void> =>
    invoke('core:configure', id, change),
  /** Restarts the session's moka between turns, so it reads moka's config again; the conversation goes on. */
  restart: (id: string): Promise<void> => invoke('core:restart', id),
  /**
   * mokaccino's own moka config folder: `offer` while the user's own moka
   * config waits to be imported or not (no moka starts until then).
   */
  mokaSetup: (): Promise<MokaSetupState> =>
    invoke('moka:setup'),
  /**
   * mokaccino's moka config, as the forms show it, and what `moka check`
   * finds. `unread`: files that are not valid TOML (left out).
   */
  mokaConfig: (): Promise<MokaConfig> => invoke('moka:config'),
  /** Writes one part (the previous files kept as `.bak`), then checks the config with moka. */
  /**
   * Saves a part of moka's config. `base`: the part as read (JSON); refused
   * ("changed on disk") when the files say otherwise now. Gives the part as
   * now on disk.
   */
  saveMoka: <Part extends keyof MokaParts>(part: Part, value: MokaParts[Part], base?: string): Promise<{ problems: ConfigProblem[]; part: MokaParts[Part] }> =>
    invoke('moka:save', part, value, base) as Promise<{ problems: ConfigProblem[]; part: MokaParts[Part] }>,
  /** A failure of the window's own, to mokaccino's log (`where`: which part). */
  log: (where: string, what: string): Promise<void> => invoke('app:log', where, what),
  openPort: (address: string): Promise<void> => invoke('app:openPort', address),
  /** moka's config changed on disk (a save, an agent, a hand edit). */
  onMokaChanged: (listener: () => void): Unsubscribe => subscribe('moka:changed', listener),
  /** What a machine (`local`, or a remote host: reached first) says about the sandboxes: backends, images. */
  sandboxMachine: (host: string): Promise<SandboxMachine> => invoke('moka:machine', host),
  /** The images sandboxes' rebuilds left behind on `host`, of `sandbox` (null: all): listed (`dry`) or removed. */
  pruneImages: (host: string, sandbox: string | null, dry: boolean): Promise<{ images: OldImage[]; removed: string[] }> =>
    invoke('moka:prune', host, sandbox, dry),
  /** A project's folder in moka's config (`projects/<key>`): its key. `make`: made when missing. */
  mokaProject: (path: string, host: string, make = false): Promise<string> => invoke('moka:project', path, host, make),
  /** Whether moka can run: its servers, the models it reaches, why a server gives none, the config's problems. `fresh`: asked again now. */
  mokaStatus: (fresh = false): Promise<MokaStatus> => invoke('moka:status', fresh),
  /** Imports the user's moka config into mokaccino's folder, or starts from moka's defaults. */
  mokaChoose: (how: 'import' | 'fresh'): Promise<void> => invoke('moka:choose', how),
  /** The session's events numbered above `after`. */
  since: (id: string, after: number): Promise<Numbered[]> => invoke('core:since', id, after),
  /**
   * Sends a message: starts a turn, or steers the running one. `images`:
   * pasted ones; each goes where its `[image #n]` marker is in the text.
   */
  prompt: (id: string, text: string, images: PastedImage[] = []): Promise<void> =>
    invoke('core:prompt', id, text, images),
  stop: (id: string): Promise<void> => invoke('core:stop', id),
  /** Stops one running command of the session (a background one), the turn going on. */
  kill: (id: string, call: string): Promise<void> => invoke('core:kill', id, call),
  /** Approves the tool call `call`, which waits for approval. */
  approve: (id: string, call: string): Promise<void> => invoke('core:approve', id, call),
  /** Denies it; `reason` reaches the model. */
  deny: (id: string, call: string, reason: string): Promise<void> =>
    invoke('core:deny', id, call, reason),
  /** Answers the waiting questions by question id; null dismisses them. */
  answer: (id: string, answers: Answers | null): Promise<void> => invoke('core:answer', id, answers),
  onEvent: (listener: (id: string, numbered: Numbered) => void): Unsubscribe =>
    subscribe('core:event', listener),
  /** A session was created or changed. */
  onSession: (listener: (info: SessionInfo) => void): Unsubscribe => subscribe('core:session', listener),
  onProjects: (listener: (projects: Project[]) => void): Unsubscribe => subscribe('core:projects', listener),
  /** A session left the list: deleted, or `away` (its host out of reach; back when it answers). */
  onRemoved: (listener: (id: string, why: RemovedWhy) => void): Unsubscribe => subscribe('core:removed', listener),
  /** Deletes a session for good (its moka stops; its files go). */
  remove: (id: string): Promise<void> => invoke('core:delete', id),
  /** The session on screen in the focused window, or null: it needs no calling. */
  view: (id: string | null): Promise<void> => invoke('core:view', id),
  /** A notification was clicked: show this session. */
  onShow: (listener: (id: string) => void): Unsubscribe => subscribe('app:show', listener),
  /** Ctrl+W: close the tab on screen (the main process keeps it from closing the window). */
  onCloseTab: (listener: () => void): Unsubscribe => subscribe('app:closeTab', listener),
  /** A call went out for `why`: its `tone` at `volume` (0–100), if it outranks what rings. */
  onChime: (listener: (why: Attention, tone: Tone, volume: number) => void): Unsubscribe =>
    subscribe('app:chime', listener),
  /** mokaccino's own settings. */
  prefs: (): Promise<Prefs> => invoke('app:prefs'),
  /** Changes some of them (`notify` merged); the result is the new settings. */
  setPrefs: (change: Partial<Prefs>): Promise<Prefs> => invoke('app:setPrefs', change),
  /** The settings changed. */
  onPrefs: (listener: (prefs: Prefs) => void): Unsubscribe => subscribe('app:prefs', listener),
  /** The window's zoom, in percent. */
  zoom: (): Promise<number> => invoke('app:zoom'),
  /** Puts text on the clipboard. */
  copy: (text: string): Promise<void> => invoke('app:copy', text),
  /** Pastes as the Edit menu does: the focused element gets a paste event with the clipboard's content. */
  paste: (): Promise<void> => invoke('app:paste'),
  /** Opens a local project's folder in the file manager. */
  reveal: (path: string): Promise<void> => invoke('app:reveal', path),
  /** How many files have unsaved changes: the window asks before closing over them. */
  setUnsaved: (count: number): Promise<void> => invoke('app:unsaved', count),
  /** Opens a terminal (a login shell) in `project`'s folder, `cols` x `rows`, in `sandbox` if given; resolves with its id. */
  openTerminal: (project: Project, cols: number, rows: number, sandbox?: string): Promise<string> =>
    invoke('terminal:open', project, cols, rows, sandbox),
  /** Bytes typed into a terminal. */
  writeTerminal: (id: string, data: string): Promise<void> => invoke('terminal:write', id, data),
  resizeTerminal: (id: string, cols: number, rows: number): Promise<void> =>
    invoke('terminal:resize', id, cols, rows),
  /** Closes a terminal: its shell and jobs get a hangup. */
  closeTerminal: (id: string): Promise<void> => invoke('terminal:close', id),
  /** What a terminal showed so far (a window that reloads), and its exit code if it ended. */
  replayTerminal: (id: string): Promise<{ data: Uint8Array; exit?: number | null }> => invoke('terminal:replay', id),
  /** The terminals that run (or ended, not closed yet). */
  terminals: (): Promise<TerminalInfo[]> => invoke('terminal:list'),
  onTerminalData: (listener: (id: string, data: Uint8Array) => void): Unsubscribe => subscribe('terminal:data', listener),
  onTerminalExit: (listener: (id: string, code: number | null) => void): Unsubscribe => subscribe('terminal:exit', listener),
}

export type MokaccinoApi = typeof api

contextBridge.exposeInMainWorld('mokaccino', api)
