/**
 * The core: the projects, every session and its files, and the intents the
 * window sends, checked before they reach moka.
 *
 * A session's moka starts on its first message (with `--load` when the
 * session has a conversation), never before: a past session opens without it.
 * A past session's events come from its conversation file, read once, the
 * first time the window asks for them.
 */
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { EventEmitter } from 'node:events'
import { stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { checkAnswers, checked, checkMessage, checkSettings, text } from './checks'
import { logged } from './log'
import { pullSandboxes, recordChanges, sandboxState, turnChanges, type SandboxState } from './setup-turn'
import { backgroundJob, betweenTurns, CHOICE_KINDS, EVENT_SCHEMA, inTurn, IMAGE_MARKER, roleHex, projectKey, MOKA_FILES, WORKTREE, type ChangedFile, type CommitInfo, type CommitPage, type RemovedWhy } from '../shared'
import type {
  Activity,
  HostState,
  Attention,
  SessionEvent,
  ChoiceKind,
  Choices,
  NamedChoice,
  OldImage,
  Project,
  SandboxImage,
  SandboxMachine,
  SandboxRun,
  SessionInfo,
  Settings,
  SetupInfo,
  FileChange,
} from '../shared'
import { mokaProjectKey, readRoles } from './moka-files'
import { checkedRev, commitArgs, comparedArgs, comparisonArgs, GIT_STATUS, historyArgs, parseCommitInfo, parseComparison, parseGitStatus, parseHistory, PDF_LIMIT, readChange, type DirEntry, type FileBytes, type GitState } from './project-files'
import { listedModels, type Moka } from './moka'
import { checkHost, type RemoteMoka } from './remote'
import { Session, type Numbered } from './session'
import { SETUP_ROLE } from './setup-role'
import { HostStore, Store, type SessionMeta, type SessionStore } from './store'
import { Terminals } from './terminals'

export type { SessionInfo }

export { MAX_PROMPT } from './checks'
/** The longest title kept from a first message. */
const TITLE = 80

/** Commits a history page has unless asked otherwise. */
const HISTORY_PAGE = 200
/** How many answers about fixed commits are kept (`Core.fixedGit`). */
const FIXED_KEPT = 500
/** A sandbox file `MOKA_FILES` may touch: under `sandboxes/`, global or a project's. */
const SANDBOX_FILE = /^(?:projects\/[A-Za-z0-9._-]+\/)?sandboxes\/[^/]+$/
const SANDBOX_DIR = /^(?:projects\/[A-Za-z0-9._-]+\/)?sandboxes$/
/** A commit's first file's diff is read with its files when it changes at most this many lines (else the tab asks before drawing it). */
const AHEAD_LINES = 5000

/** Sandbox backends that share a container per project (must be started before chatting). */
const CONTAINER_SANDBOXES = new Set(['podman', 'docker'])

/** A commit named by its whole hash (null: before the first commit): what it holds never changes. */
const fixedRev = (rev: string | null): boolean => rev === null || /^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(rev)

export interface CoreEvents {
  event: [string, Numbered]
  /** A session was created or changed (status, title, outcome, dates). */
  session: [SessionInfo]
  /** The project list changed. */
  projects: [Project[]]
  /** A session is gone: deleted, or `away` (its host out of reach: it comes back when it answers). */
  removed: [string, RemovedWhy]
  /** A remote host's state changed (all of them, by host). */
  hosts: [Record<string, HostState>]
  /** A session the user is not looking at now needs them (each time it starts to). */
  attention: [SessionInfo, Attention]
}

interface Entry {
  id: string
  /** Where it runs and is kept: `local`, or its project's ssh host. */
  host: string
  session: Session
  meta: SessionMeta
  /** The conversation file has been read into the session's events. */
  restored?: Promise<void>
  starting?: Promise<unknown>
  /** Its sandbox's container is starting before a turn begins. */
  startingSandbox?: boolean
  /** Deleted: nothing more is written for it. */
  deleted?: boolean
  /** No message sent yet: kept in memory only, never written (an empty session is not kept). */
  empty?: boolean
  /** The writes of `session.json`, one after the other. */
  writing?: Promise<void>
  /** State-changing operations on this session, one after the other. */
  queue?: Promise<void>
  /** What the running turn is doing (sent with the session's info). */
  activity: Activity | null
  /** Its background commands running (their call ids). */
  background: Set<string>
  /** The config version its moka started with (`Core.config`). */
  config?: number
  /** The status last told, to see what changed. */
  status: SessionInfo['status']
  /** Past events are being read back from the file: they change nothing (no call, no date, no settings). */
  replaying?: boolean
  /** A setup session's sandboxes as its running turn found them, to see what the turn changed. */
  before?: Promise<SandboxState | undefined>
  /** Its sandbox's files, or its settings, changed since its moka started: a restart applies them. */
  outdated?: boolean
  /** Messages sent to it, counted as they are asked (before moka says a turn started). */
  sent?: number
}

export interface CoreOptions {
  moka: Moka
  /** `XDG_STATE_HOME/mokaccino`. */
  stateDir: string
  /** Makes the sandbox setup role ready (written in moka's config), before a setup session starts. */
  prepareSetup?: () => Promise<void>
  /** moka on a remote host (`RemoteMoka`, with `moka` as its base); none: remote projects cannot run. */
  remote?: (host: string) => RemoteMoka
  /** How long a host only browsed stays connected (ms); `BROWSED_KEPT` by default. */
  browsedKept?: number
}

/** A remote host: its moka, its sessions' store, how it is reached. */
interface Host {
  moka: RemoteMoka
  store: HostStore
  state: HostState
  /** Its sessions being listed. */
  loading?: Promise<void>
  /** Browsed only (no project there yet): the connection ends when this fires. */
  idle?: ReturnType<typeof setTimeout>
}

/** How long a host browsed in the folder picker, with no project there, stays connected (ms). */
const BROWSED_KEPT = 2 * 60 * 1000

export class Core extends EventEmitter<CoreEvents> {
  private readonly moka: Moka
  /** git's answers about fixed commits (by hash: they never change), the last `FIXED_KEPT`; one being read is shared. */
  private readonly fixed = new Map<string, Promise<string | null>>()
  private readonly store: Store
  private readonly prepareSetup: () => Promise<void>
  private readonly remote?: (host: string) => RemoteMoka
  private readonly browsedKept: number
  private readonly remotes = new Map<string, Host>()
  private readonly entries = new Map<string, Entry>()
  /** Work events started, not awaited (`later`). */
  private readonly pending = new Set<Promise<unknown>>()
  /** `close` was called. */
  private closed = false
  /** The settings last picked: a new session starts with them. */
  private last: Settings = {}
  private projectList: Project[] = []
  /** The session on screen in a focused window, if any. */
  private viewing: string | null = null
  /**
   * The sandboxes this run used, per project (a chat ran in one, a terminal
   * opened in one, one started by hand): their containers stop when the app
   * quits, if the user wants (`close`).
   */
  private readonly used = new Map<string, { project: Project; sandbox: string }>()
  /** In-flight container starts, shared by concurrent chats and manual starts. */
  private readonly startingSandboxes = new Map<string, Promise<void>>()
  /** moka's config version: one more at each save from the settings. */
  private config = 0
  /** The terminals, of every project (`openTerminal`; the rest is theirs). */
  readonly terminals = new Terminals()

  constructor(options: CoreOptions) {
    super()
    this.moka = options.moka
    this.store = new Store(options.stateDir)
    this.prepareSetup = options.prepareSetup ?? (async () => {})
    this.remote = options.remote
    this.browsedKept = options.browsedKept ?? BROWSED_KEPT
  }

  /** A session saved with nothing in it (older versions did): removed, and true. */
  private async leftEmpty(moka: Moka, store: SessionStore, id: string, meta: SessionMeta): Promise<boolean> {
    if (meta.title || meta.number || (await moka.readFile(store.conversation(id))) !== undefined) return false
    await store.removeSession(id)
    return true
  }

  /** Reads the projects and the sessions from disk; empty ones (older versions saved them) go. */
  async load(): Promise<void> {
    this.projectList = await this.store.projects()
    this.last = await this.store.lastSettings()
    for (const [id, meta] of await this.store.sessions()) {
      if (this.entries.has(id)) continue
      if (meta.project.host !== 'local') continue
      if (await this.leftEmpty(this.moka, this.store, id, meta)) continue
      this.add(id, meta)
    }
    // Remote hosts are reached in the background: their sessions come when they answer.
    for (const host of new Set(this.projectList.map((project) => project.host))) {
      if (host !== 'local') void this.reach(host).catch(() => {})
    }
  }

  /** Every remote host of a project, and how it is reached. */
  hosts(): Record<string, HostState> {
    return Object.fromEntries([...this.remotes].map(([host, known]) => [host, { ...known.state }]))
  }

  /**
   * Reaches a remote host (again, if it was unreachable) and lists its
   * sessions. Rejects when it cannot be reached; its state says why.
   */
  async reach(host: string): Promise<void> {
    const known = this.hostOf(checkHost(host))
    if (known.state.state === 'ready') return
    known.loading ??= (async () => {
      this.setHost(known, host, { state: 'connecting' })
      try {
        for (const [id, meta] of await known.store.sessions()) {
          if (this.entries.has(id) || meta.project.host !== host) continue
          if (await this.leftEmpty(known.moka, known.store, id, meta)) continue
          this.emit('session', this.info(this.add(id, meta)))
        }
        this.setHost(known, host, { state: 'ready' })
      } catch (error) {
        this.setHost(known, host, { state: 'unreachable', error: (error as Error).message })
        throw error
      } finally {
        known.loading = undefined
      }
    })()
    await known.loading
  }

  /** The folders in a folder of a host (`~` by default; `local`: this machine), for the folder pickers; reaches it. */
  async folders(host: string, path: unknown = '~'): Promise<{ path: string; folders: string[] }> {
    const where = text(path, 'path')
    if (where !== '~' && !where.startsWith('/') && !where.startsWith('~/')) throw new Error('a folder is an absolute path')
    if (host === 'local') return this.moka.folders(where)
    const known = this.hostOf(checkHost(host))
    try {
      return await known.moka.folders(where)
    } finally {
      this.letGo(host, known)
    }
  }

  /**
   * A host with no project, browsed in the folder picker: its connection
   * (and the core's record of it) ends `BROWSED_KEPT` after the last look,
   * rather than staying until the app quits. A project there keeps it.
   */
  private letGo(host: string, known: Host): void {
    clearTimeout(known.idle)
    if (this.projectList.some((project) => project.host === host)) return
    known.idle = setTimeout(() => {
      if (this.projectList.some((project) => project.host === host) || this.remotes.get(host) !== known) return
      known.moka.close()
      this.remotes.delete(host)
      this.emit('hosts', this.hosts())
    }, this.browsedKept)
    known.idle.unref?.()
  }

  private hostOf(host: string): Host {
    let known = this.remotes.get(host)
    if (!known) {
      if (!this.remote) throw new Error('remote hosts are not available')
      const moka = this.remote(host)
      known = { moka, store: new HostStore(moka), state: { state: 'connecting' } }
      this.remotes.set(host, known)
    }
    return known
  }

  private setHost(known: Host, host: string, state: HostState): void {
    known.state = state
    if (state.state === 'unreachable') {
      // Its sessions cannot be reached: out of the sidebar until it answers.
      for (const entry of [...this.entries.values()]) {
        if (entry.host !== host || entry.session.status !== 'stopped') continue
        this.entries.delete(entry.id)
        this.emit('removed', entry.id, 'away')
      }
    }
    this.emit('hosts', this.hosts())
    this.emit('projects', this.projects())
  }

  /** Opens a terminal in a known project's folder, on its host; in its `sandbox` when given. Resolves with its id. */
  async openTerminal(project: unknown, cols: unknown, rows: unknown, sandbox?: unknown): Promise<string> {
    const known = this.knownProject(project)
    const inside = sandbox === undefined || sandbox === null ? undefined : checked(sandbox, 'sandbox')
    this.use(known, inside)
    return this.terminals.open(this.mokaOf(known.host), { ...known }, cols, rows, inside)
  }

  /** A project of the sidebar, as the window names it (never any other folder). */
  private knownProject(project: unknown): Project {
    const given = project as Partial<Project> | null
    const known = this.projectList.find((one) => given && one.host === given.host && one.path === given.path)
    if (!known) throw new Error('no such project')
    return known
  }

  /**
   * Where the workspace reads and writes: a project of the sidebar, or a
   * session's (by its id). A project needs no session.
   */
  private placeOf(where: unknown): { host: string; path: string } {
    if (typeof where !== 'string') return this.knownProject(where)
    const { host, meta } = this.entry(where)
    return { host, path: meta.project.path }
  }
  /**
   * Where a file is read and written: a place, or `MOKA_FILES` (mokaccino's
   * own moka config: the sandboxes' files, opened as file tabs).
   */
  private filesOf(where: unknown): { host: string; path: string } {
    if (where !== MOKA_FILES) return this.placeOf(where)
    const folder = this.moka.configFolder()
    if (!folder) throw new Error('no moka config folder')
    return { host: 'local', path: folder }
  }


  private mokaOf(host: string): Moka {
    return host === 'local' ? this.moka : this.hostOf(host).moka
  }

  private storeOf(host: string): SessionStore {
    return host === 'local' ? this.store : this.hostOf(host).store
  }

  projects(): Project[] {
    return [...this.projectList]
  }

  /** Adds a project to the sidebar (once): a folder of this machine, or of an ssh host (then reached). */
  async addProject(path: string, host = 'local'): Promise<Project> {
    if (typeof path !== 'string' || !isAbsolute(path) || path.length > 4096) throw new Error('a project is an absolute path')
    if (host !== 'local') checkHost(host)
    const project: Project = { host, path }
    if (!this.projectList.some((known) => same(known, project))) {
      this.projectList = [...this.projectList, project]
      await this.store.saveProjects(this.projectList)
      this.emit('projects', this.projects())
    }
    if (host !== 'local') await this.reach(host)
    return project
  }

  /**
   * Removes a project from the sidebar. Its sessions stop (saving) and stay
   * on disk: opening the project again brings them back.
   */
  async removeProject(path: string, host = 'local'): Promise<void> {
    const project: Project = { host: String(host), path }
    await Promise.all(
      [...this.entries.values()]
        .filter(({ meta }) => same(meta.project, project))
        .map(({ session }) => session.close()),
    )
    for (const terminal of this.terminals.list()) if (same(terminal.project, project)) this.terminals.close(terminal.id)
    this.projectList = this.projectList.filter((known) => !same(known, project))
    await this.store.saveProjects(this.projectList)
    this.emit('projects', this.projects())
  }

  /**
   * Deletes a project's sessions for good (each as `delete` does), then
   * removes the project from the sidebar. Its folder is not touched. A
   * remote project's host is reached first: its sessions are listed there.
   */
  async deleteProject(path: string, host = 'local'): Promise<void> {
    const project: Project = { host: String(host), path }
    if (!this.projectList.some((known) => same(known, project))) throw new Error('no such project')
    if (project.host !== 'local') await this.reach(project.host)
    for (const [id, { meta }] of [...this.entries]) {
      if (same(meta.project, project)) await this.delete(id)
    }
    await this.removeProject(path, project.host)
  }

  /** The sessions of the projects in the sidebar. */
  list(): SessionInfo[] {
    return [...this.entries.values()]
      .filter(({ meta }) => this.projectList.some((project) => same(project, meta.project)))
      .map((entry) => this.info(entry))
  }

  /**
   * A new session in a project of the sidebar, with `settings` over the
   * ones last picked; moka starts on its first message. It is written to
   * disk only then: an empty session is not kept. With no server
   * at all (nothing picked yet: moka serve keeps no last choice), moka's
   * default model, else the first it lists, as moka's TUI picks one.
   */
  async create(where: string | Project, settings: Settings = {}, setup?: SetupInfo): Promise<SessionInfo> {
    const wanted: Project = typeof where === 'string' ? { host: 'local', path: where } : where
    const project = this.projectList.find((known) => same(known, wanted))
    if (!project) throw new Error('no such project')
    if (project.host !== 'local') await this.reach(project.host)
    const chosen: Settings = { ...this.last, ...settings }
    if (!chosen.server) Object.assign(chosen, await this.defaultModel(project))
    // A new chat starts in its project's default sandbox, or in none when the project has none: never in
    // the one last picked elsewhere (not one asked for, not a setup session). Not read: moka's own choice.
    if (!setup && !('sandbox' in settings)) {
      const sandbox = await this.mokaOf(project.host).projectSandbox(project.path).catch(() => undefined)
      if (sandbox === undefined) delete chosen.sandbox
      else chosen.sandbox = sandbox
    }
    const now = new Date().toISOString()
    const id = randomUUID()
    const number = setup ? undefined : this.nextNumber(project)
    const meta: SessionMeta = { project, settings: chosen, created: now, updated: now, seen: now, ...(number && { number }), ...(setup && { setup }) }
    const entry = this.add(id, meta)
    entry.empty = true
    entry.restored = Promise.resolve() // nothing to read yet
    this.emit('session', this.info(entry))
    return this.info(entry)
  }

  /**
   * A sandbox setup session, from session `from` (its project and model), or
   * from a project of the sidebar with no session (the last model chosen):
   * mokaccino's setup role, no sandbox (it writes moka's config). `sandbox`:
   * started to change that one.
   */
  async createSetup(from: unknown, sandbox?: string): Promise<SessionInfo> {
    const origin = typeof from === 'string' ? this.entry(from) : undefined
    const project = origin?.meta.project ?? this.knownProject(from)
    if (sandbox !== undefined) checked(sandbox, 'sandbox')
    // On a remote host the role comes with the config mokaccino sends there.
    if (project.host !== 'local') await this.reach(project.host)
    await this.prepareSetup()
    const { server, model, effort } = origin?.meta.settings ?? (this.last.server ? this.last : await this.defaultModel(project))
    return this.create(
      project,
      { server, model, effort, role: SETUP_ROLE, sandbox: null },
      { ...(origin && { origin: origin.id }), ...(sandbox && { sandbox }), changes: [] },
    )
  }

  /** The session's events numbered above `after`; a past one's come from its file. */
  async since(id: string, after: number): Promise<Numbered[]> {
    const entry = this.entry(id)
    await this.restore(entry)
    return entry.session.since(after)
  }

  /**
   * Starts a session's conversation over, between turns (a chat's Reset):
   * its moka stops, its conversation file goes; the next message starts it
   * afresh, with the same settings and title. A setup session forgets what
   * its turns changed.
   */
  async reset(id: string): Promise<void> {
    const entry = this.entry(id)
    return this.serialize(entry, async () => {
      this.between(entry)
      await entry.restored?.catch(() => {})
      await entry.starting?.catch(() => {})
      await entry.session.close()
      await entry.writing
      await this.mokaOf(entry.host).removeFile(this.storeOf(entry.host).conversation(id))
      // Nothing to read back: the transcript starts over.
      entry.restored = Promise.resolve()
      entry.session.reset([])
      entry.background.clear()
      entry.activity = null
      entry.before = undefined
      delete entry.meta.lastOutcome
      const setup = entry.meta.setup
      if (setup) {
        // Still about the sandbox its turns made (a new one's conversation, its tab).
        const made = setup.changes.find((change) => !change.removed)?.name
        if (!setup.sandbox && made) setup.sandbox = made
        setup.changes = []
      }
      entry.meta.updated = new Date().toISOString()
      await this.save(entry)
    })
  }

  /** Renames a session; an empty title goes back to "Chat #n" (one from before numbers: its first message). */
  async rename(id: string, title: string): Promise<void> {
    const entry = this.entry(id)
    entry.meta.title = text(title, 'title', true).replace(/\s+/g, ' ').trim().slice(0, 200) || undefined
    if (!entry.meta.title && !entry.meta.number) await this.titleFromConversation(entry)
    await this.save(entry)
  }

  /**
   * Deletes a session for good: its moka stops (a running turn too), then its
   * conversation and its folder go.
   */
  async delete(id: string): Promise<void> {
    const entry = this.entry(id)
    entry.deleted = true
    if (this.viewing === id) this.viewing = null
    this.entries.delete(id)
    await entry.starting?.catch(() => {})
    await entry.session.close()
    await entry.queue?.catch(() => {})
    await entry.writing
    const store = this.storeOf(entry.host)
    await this.mokaOf(entry.host).removeFile(store.conversation(id))
    await store.removeSession(id)
    this.emit('removed', id, 'deleted')
  }

  /**
   * Sends a message: starts a turn (starting moka if needed), or steers the
   * running one. `images`: pasted ones; those whose `[image #n]` marker is in
   * the text go with it.
   */
  async prompt(id: string, message: string, images: unknown = []): Promise<void> {
    const entry = this.entry(id)
    const attached = checkMessage(message, images)
    // Noted at once (before serialization): an in-flight configure skips relaunching and marks stale instead.
    entry.sent = (entry.sent ?? 0) + 1
    return this.serialize(entry, () => this.sendPrompt(entry, message, attached))
  }

  private async sendPrompt(
    entry: Entry,
    message: string,
    attached: ReturnType<typeof checkMessage>,
    sandboxReady = false,
  ): Promise<void> {
    const { session, meta } = entry
    if (!sandboxReady) await this.ensureSandbox(entry)
    if (entry.deleted) throw new Error('no such session')
    if (this.closed) throw new Error('mokaccino is closing')
    // The window puts the message back: it would be lost otherwise.
    if (!(await this.running(entry))) throw new Error(NOT_STARTED)
    // A new turn (not steering): the sandboxes as they are, to compare at its end.
    if (meta.setup && session.status === 'idle') await this.beginSetupTurn(entry)
    await session.prompt(message, attached)
    if (!meta.title && !meta.number) meta.title = titleOf(message.replace(IMAGE_MARKER, 'image'))
    meta.updated = new Date().toISOString()
    entry.empty = false
    await this.save(entry)
  }

  /** A folder of the session's project (relative; '' the project itself): its entries, folders first. */
  async folder(where: unknown, path: string): Promise<DirEntry[]> {
    const { host, path: root } = this.placeOf(where)
    return this.mokaOf(host).projectEntries(root, String(path ?? ''))
  }

  /** A file of the session's project: its size and bytes (base64), unless over `READ_LIMIT`. */
  async bytes(where: unknown, path: string): Promise<FileBytes> {
    const { host, path: root } = this.filesOf(where)
    return this.mokaOf(host).projectBytes(root, where === MOKA_FILES ? sandboxPath(path) : String(path))
  }

  /**
   * A PDF of a project of the sidebar (its key, `projectKey`), for its
   * viewer: up to `PDF_LIMIT`, not the read limit. Undefined: no such
   * project, not a PDF, or too big.
   */
  async pdf(key: string, path: string): Promise<{ data: Buffer } | { size: number } | undefined> {
    const project = this.projectList.find((one) => projectKey(one) === key)
    if (!project || !/\.pdf$/i.test(path)) return undefined
    const read = await this.mokaOf(project.host).projectBytes(project.path, path, PDF_LIMIT)
    return read.data === undefined ? { size: read.size } : { data: Buffer.from(read.data, 'base64') }
  }

  /** A file operation from the file tree, in the session's project: the path it made (FileChange). */
  async change(where: unknown, change: unknown): Promise<string> {
    const { host, path: root } = this.filesOf(where)
    const operation = readChange(change)
    if (where === MOKA_FILES) sandboxChange(operation)
    const made = await this.mokaOf(host).projectChange(root, operation)
    if (where === MOKA_FILES) {
      const names = new Set([sandboxName(made)])
      if (operation.op === 'move') names.add(sandboxName(operation.from))
      this.sandboxesChanged([...names])
    }
    return made
  }

  /**
   * Files or folders of this machine (pasted or dropped on the file tree,
   * by their full paths) added to the session's project in `into`, each
   * under a free name, on whatever host: what was made.
   */
  async bring(where: unknown, into: string, paths: unknown): Promise<{ path: string; dir: boolean }[]> {
    if (!Array.isArray(paths) || !paths.every((path) => typeof path === 'string' && isAbsolute(path))) throw new Error('full paths, to bring in')
    const { host, path: root } = this.placeOf(where)
    const made: { path: string; dir: boolean }[] = []
    for (const path of paths as string[]) {
      const dir = await stat(path).then((info) => info.isDirectory())
      made.push({ path: await this.mokaOf(host).projectBring(root, String(into), path), dir })
    }
    return made
  }

  /**
   * A project's sandbox (moka's active one, see `Moka.projectSandbox`):
   * where its new chats start and its terminals open; null: none.
   */
  async projectSandbox(where: unknown): Promise<string | null> {
    const project = this.knownProject(where)
    return this.mokaOf(project.host).projectSandbox(project.path)
  }

  /** A project's sandboxes and their containers (`Moka.sandboxStatus`). */
  async sandboxStatus(where: unknown): Promise<SandboxRun[]> {
    const project = this.knownProject(where)
    return this.mokaOf(project.host).sandboxStatus(project.path)
  }

  /** Starts, stops or restarts a project's sandbox (`Moka.sandboxAct`). */
  async sandboxAct(where: unknown, sandbox: unknown, action: unknown): Promise<void> {
    const project = this.knownProject(where)
    if (action !== 'start' && action !== 'stop' && action !== 'restart') throw new Error('bad action')
    const name = checked(sandbox, 'sandbox')
    if (action === 'start') return this.startSandbox(project, name)
    await this.mokaOf(project.host).sandboxAct(project.path, name, action)
    if (action !== 'stop') this.use(project, name)
  }

  /** Starts a project's sandbox container once when concurrent callers ask together. */
  private async startSandbox(project: Project, name: string): Promise<void> {
    const key = `${projectKey(project)}\0${name}`
    let pending = this.startingSandboxes.get(key)
    if (!pending) {
      pending = this.mokaOf(project.host)
        .sandboxAct(project.path, name, 'start')
        .then(() => {
          this.use(project, name)
        })
        .finally(() => {
          if (this.startingSandboxes.get(key) === pending) this.startingSandboxes.delete(key)
        })
      this.startingSandboxes.set(key, pending)
    }
    await pending
  }

  /** The sandbox an entry runs in (its own, else its project's active one); null when bare. */
  private async sandboxOf(entry: Entry): Promise<string | null> {
    if (entry.meta.settings.sandbox !== undefined) return entry.meta.settings.sandbox
    return this.mokaOf(entry.host).projectSandbox(entry.meta.project.path).catch(() => null)
  }

  /**
   * Starts a podman/docker sandbox's container before a new turn begins if it
   * is not running (moka otherwise leaves it stopped until a tool call).
   * Rejects with the runtime error when it cannot start, so the prompt is
   * refused and put back instead of failing mid-turn.
   */
  private async ensureSandbox(entry: Entry): Promise<void> {
    if (inTurn(entry.session.status)) return
    const name = await this.sandboxOf(entry)
    if (!name) return
    let runs: SandboxRun[]
    try {
      runs = await this.mokaOf(entry.host).sandboxStatus(entry.meta.project.path, name)
    } catch (error) {
      // A running moka whose sandbox file changed/disappeared keeps its old spec until restarted.
      if (entry.session.status === 'idle' && this.stale(entry)) return
      throw error
    }
    const run = runs.find((one) => one.name === name)
    if (!run || !CONTAINER_SANDBOXES.has(run.type)) return
    const running =
      entry.session.status === 'idle' && this.stale(entry)
        ? run.containers.some((one) => one.running)
        : run.containers.some((one) => one.running && one.current)
    if (running) return
    entry.startingSandbox = true
    this.emit('session', this.info(entry))
    try {
      await this.startSandbox(entry.meta.project, name)
    } finally {
      entry.startingSandbox = false
      if (!entry.deleted) this.emit('session', this.info(entry))
    }
  }

  /** Notes that `project` used `sandbox` this run (none: nothing). */
  private use(project: Project, sandbox: string | null | undefined): void {
    if (sandbox) this.used.set(`${projectKey(project)}\0${sandbox}`, { project: { host: project.host, path: project.path }, sandbox })
  }

  /**
   * Stops the containers of the sandboxes this run used (`moka sandbox
   * stop`; bubblewrap has none), all at once, for at most `within` ms.
   */
  private async stopUsed(within = 8000): Promise<void> {
    const all = [...this.used.values()]
    this.used.clear()
    let timer: ReturnType<typeof setTimeout> | undefined
    const late = new Promise<void>((done) => (timer = setTimeout(done, within)))
    const stops = Promise.all(
      all.map(({ project, sandbox }) =>
        this.mokaOf(project.host).sandboxAct(project.path, sandbox, 'stop').catch(logged(`stop the sandbox ${sandbox}`)),
      ),
    )
    await Promise.race([stops, late])
    clearTimeout(timer)
  }

  /** Makes `sandbox` a project's sandbox; null: none (git then runs on its machine, bare). */
  async setProjectSandbox(where: unknown, sandbox: unknown): Promise<void> {
    const project = this.knownProject(where)
    await this.mokaOf(project.host).setProjectSandbox(project.path, sandbox === null ? null : checked(sandbox, 'sandbox'))
  }

  /**
   * A page of the project's history (FOUNDATIONAL_DECISIONS.md, 2026-12-12):
   * `limit` commits after `skip`, newest first; every local branch and tag
   * (`all`), else HEAD's line. null: no repository, or no commit yet.
   */
  async history(where: unknown, skip: unknown, limit: unknown, all: unknown): Promise<CommitPage | null> {
    const { host, path: root } = this.placeOf(where)
    const count = Math.min(Math.max(1, Math.floor(Number(limit)) || HISTORY_PAGE), 1000)
    const output = await this.mokaOf(host).projectGit(root, historyArgs(Math.max(0, Math.floor(Number(skip)) || 0), count, all === true))
    return output === null ? null : parseHistory(output, count)
  }

  /**
   * git in a project, its answer kept when it is about fixed commits only
   * (full hashes: what they hold never changes), so a commit seen again
   * shows at once (on a remote host each call is a round trip); one asked
   * again while it is read is read once.
   */
  private fixedGit(host: string, root: string, args: string[], revs: (string | null)[]): Promise<string | null> {
    const moka = this.mokaOf(host)
    if (!revs.every(fixedRev)) return moka.projectGit(root, args)
    const key = [host, root, ...args].join('\0')
    const kept = this.fixed.get(key)
    if (kept) {
      // Last used, last out.
      this.fixed.delete(key)
      this.fixed.set(key, kept)
      return kept
    }
    const output = moka.projectGit(root, args)
    this.fixed.set(key, output)
    // Failed: asked again next time.
    output.catch(() => this.fixed.get(key) === output && this.fixed.delete(key))
    if (this.fixed.size > FIXED_KEPT) this.fixed.delete(this.fixed.keys().next().value!)
    return output
  }

  /** One commit, its whole message; null when there is no such commit. */
  async commit(where: unknown, hash: unknown): Promise<CommitInfo | null> {
    const { host, path: root } = this.placeOf(where)
    const output = await this.fixedGit(host, root, commitArgs(String(hash)), [String(hash)])
    return (output !== null && parseCommitInfo(output)) || null
  }

  /**
   * What changed from `base` to `compared`, file by file: two commits, a
   * commit and the files on disk (`WORKTREE`, new files git does not know
   * as added), or a first commit alone (`base` null). null: no repository,
   * or a side that is not a commit.
   */
  async comparison(where: unknown, base: unknown, compared: unknown): Promise<ChangedFile[] | null> {
    const { host, path: root } = this.placeOf(where)
    const [from, to] = [base === null ? null : checkedRev(String(base)), checkedRev(String(compared))]
    if (from === to) return []
    const moka = this.mokaOf(host)
    const [lines, kinds] = comparisonArgs(from, to)
    const [numstat, names] = await Promise.all([this.fixedGit(host, root, lines, [from, to]), this.fixedGit(host, root, kinds, [from, to])])
    if (numstat === null || names === null) return null
    const files = parseComparison(numstat, names)
    // The files on disk on one side: the new ones git does not know, added (or, on the base's side, deleted).
    if (from === WORKTREE || to === WORKTREE) {
      const status = await moka.projectGit(root, GIT_STATUS)
      for (const file of status === null ? [] : parseGitStatus(status).files) {
        if (file.status === '?') files.push({ path: file.path, status: to === WORKTREE ? 'A' : 'D', added: 0, removed: 0, untracked: true })
      }
    }
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    // Two commits: the first file's diff read now, kept, for the tab that shows it next (one round, not two).
    const first = files[0]
    if (fixedRev(from) && fixedRev(to) && first && !first.binary && first.added + first.removed <= AHEAD_LINES) {
      void this.compared(where, from, to, first.path, first.from).catch(() => undefined)
    }
    return files
  }

  /** One file's diff from `base` to `compared` (`comparison`'s sides; a rename: its old path, `from`); null: none to give. */
  async compared(where: unknown, base: unknown, compared: unknown, path: unknown, from?: unknown): Promise<string | null> {
    const { host, path: root } = this.placeOf(where)
    const sides = [base === null ? null : checkedRev(String(base)), checkedRev(String(compared))] as const
    const args = comparedArgs(sides[0], sides[1], String(path), from === undefined ? undefined : String(from))
    return args.length ? this.fixedGit(host, root, args, [...sides]) : ''
  }

  /** The session's project's repository: its branch and changed files; null when it is not in one. */
  async git(where: unknown): Promise<GitState | null> {
    const { host, path: root } = this.placeOf(where)
    const output = await this.mokaOf(host).projectGit(root, GIT_STATUS)
    return output === null ? null : parseGitStatus(output)
  }

  /**
   * A session's (its id): the project's files and folders for the `@`
   * picker (folders end with `/`), as moka lists them: it follows moka's
   * context settings. Starts the session's moka if needed; empty if it
   * cannot start. A project of the sidebar: all its files, as git lists
   * them (else a walk), for quick open; no moka needed.
   */
  async files(where: unknown): Promise<string[]> {
    if (typeof where !== 'string') {
      const project = this.knownProject(where)
      return this.mokaOf(project.host).projectFiles(project.path)
    }
    const entry = this.entry(where)
    if (!(await this.running(entry))) return []
    return entry.session.files()
  }

  /** moka's default model in a project (else its first), as `{server, model}`; none: `{}`. */
  private async defaultModel(project: Project): Promise<Settings> {
    const { items } = await this.mokaOf(project.host)
      .list(['models'], project.path)
      .catch((error: unknown) => (logged('default model')(error), { items: [] as unknown[] }))
    const models = listedModels(items)
    const model = models.find((item) => item.default) ?? models[0]
    return model ? { server: model.server, model: model.name } : {}
  }

  /**
   * Edits a message the user sent, between turns: moka's history is cut from
   * it on (what followed goes), then `text` is sent in its place.
   */
  async edit(id: string, message: string, text: string, images: unknown = []): Promise<void> {
    const entry = this.entry(id)
    // All of it checked before the rewind: a refusal after it would leave the history cut.
    const attached = checkMessage(text, images)
    const from = checked(message, 'message id')
    return this.serialize(entry, async () => {
      this.between(entry)
      await this.ensureSandbox(entry)
      if (entry.deleted) throw new Error('no such session')
      if (this.closed) throw new Error('mokaccino is closing')
      if (!(await this.running(entry))) throw new Error(NOT_STARTED)
      await entry.session.rewind({ id: from })
      await this.reread(entry)
      await this.sendPrompt(entry, text, attached, true)
    })
  }

  /**
   * Asks the agent's questions again, between turns: the answer to the ask
   * call `call` and everything after go, and the turn resumes from the call.
   */
  async redo(id: string, call: string): Promise<void> {
    const entry = this.entry(id)
    const callId = checked(call, 'tool call id')
    return this.serialize(entry, async () => {
      this.between(entry)
      await this.ensureSandbox(entry)
      if (entry.deleted) throw new Error('no such session')
      if (this.closed) throw new Error('mokaccino is closing')
      if (!(await this.running(entry))) throw new Error(NOT_STARTED)
      await entry.session.rewind({ call: callId })
      await this.reread(entry)
      if (entry.meta.setup) await this.beginSetupTurn(entry)
      await entry.session.resume()
    })
  }

  /**
   * Compacts the conversation now, between turns, as moka's `/compact`: the
   * older turns become a summary; the transcript shows it as it streams.
   */
  async compact(id: string): Promise<void> {
    const entry = this.entry(id)
    return this.serialize(entry, async () => {
      this.between(entry)
      if (!(await this.running(entry))) throw new Error(NOT_STARTED)
      await entry.session.compact()
    })
  }

  /** What moka offers for this session (`moka list <what> --json`, in its project). */
  async choices(where: unknown, what: ChoiceKind): Promise<Choices> {
    const { host, path: root } = this.placeOf(where)
    if (!CHOICE_KINDS.includes(what as ChoiceKind)) throw new Error('bad choice')
    const choices = await this.mokaOf(host).list([what], root)
    const folder = this.moka.env['MOKA_CONFIG_DIR']
    if (what !== 'roles') return choices
    // moka does not list a role's color: read from the role files (mokaccino's own folder).
    const { roles } = folder ? await readRoles(folder) : { roles: [] }
    // The global roles' colors, then this project's own (they win, as in moka).
    const key = mokaProjectKey(root)
    const colors = new Map(
      [...roles.filter((role) => !role.scope), ...roles.filter((role) => role.scope === 'local' && role.project === key)].map((role) => [role.name, role.color]),
    )
    const items = choices.items.map((item) => {
      // A row of moka's, read: only one with a name gets a color.
      const name = (item as { name?: unknown } | null)?.name
      // Every role colored: its own, else one by default (`roleHex`).
      return typeof name === 'string' ? { ...(item as NamedChoice), color: roleHex(name, colors.get(name)) } : item
    })
    return { ...choices, items }
  }

  /**
   * Changes a session's settings, between turns only. A running moka is
   * restarted at once with `--load` and the new flags (moka's settings are
   * fixed per process; its background commands die with it). A failed
   * restart is in the session's events (a Failure).
   */
  async configure(id: string, change: unknown): Promise<void> {
    const entry = this.entry(id)
    const settings = checkSettings(change)
    // Captured before serialization so a prompt queued right after keeps this moka running and marks it stale.
    const sent = entry.sent
    return this.serialize(entry, async () => {
      if (!betweenTurns(entry.session.status)) {
        throw new Error('settings change between turns')
      }
      if (entry.meta.setup && ('role' in settings || 'sandbox' in settings)) {
        throw new Error("a setup session's role and sandbox are fixed")
      }
      Object.assign(entry.meta.settings, settings)
      await this.save(entry)
      // What the next session starts with (a setup session's role and sandbox are its own).
      const { server, model, effort } = entry.meta.settings
      this.last = entry.meta.setup ? { ...this.last, server, model, effort } : { ...entry.meta.settings }
      await this.store.saveLastSettings(this.last)
      if (entry.session.status === 'idle' && entry.sent === sent) return this.relaunch(entry)
      // A message came while they were saved (its turn may not have started yet): its moka keeps the old
      // ones, and says so until restarted.
      if (!['stopped', 'crashed'].includes(entry.session.status)) {
        entry.outdated = true
        this.emit('session', this.info(entry))
      }
    })
  }

  /**
   * moka's config was saved (the settings): each running moka still has the
   * old one, and says so (`stale`) until restarted. Nothing restarts by itself.
   */
  configChanged(): void {
    this.config++
    for (const { moka } of this.remotes.values()) moka.configChanged()
    for (const entry of this.entries.values()) this.emit('session', this.info(entry))
  }

  /**
   * Sandbox files changed (a setup session's turn, or the settings): the
   * hosts get the config again, and only the running sessions that use one
   * of `names` need a restart (`stale`).
   */
  sandboxesChanged(names: string[]): void {
    for (const { moka } of this.remotes.values()) moka.configChanged()
    for (const entry of this.entries.values()) {
      const sandbox = entry.meta.settings.sandbox
      if (!sandbox || !names.includes(sandbox) || ['stopped', 'crashed'].includes(entry.session.status)) continue
      entry.outdated = true
      this.emit('session', this.info(entry))
    }
  }

  /**
   * What a machine says about the sandboxes (the Sandboxes panel): its
   * backends, and each sandbox's image, built there or not. `local`: this
   * machine (`paths`: the projects whose own sandboxes to list too); else a
   * remote host, reached first.
   */
  async sandboxMachine(host: string, paths: string[] = []): Promise<SandboxMachine> {
    const remote = host !== 'local'
    if (remote) await this.reach(checkHost(host))
    const moka = this.mokaOf(host)
    const where = remote ? ['~'] : [homedir(), ...paths.filter((path) => isAbsolute(path) && existsSync(path))]
    const [backends, ...lists] = await Promise.all([moka.backends(), ...where.map((cwd) => moka.list(['sandboxes'], cwd))])
    const images: Record<string, SandboxImage | null> = {}
    for (const { items } of lists) {
      for (const item of items) {
        const row = item as Record<string, unknown>
        if (typeof row['name'] !== 'string') continue
        images[row['name']] = typeof row['image'] === 'string' && row['image'] ? sandboxImage(row) : null
      }
    }
    const folder = moka.configFolder()
    return { backends, images, ...(folder && { folder }) }
  }

  /**
   * The images the rebuilds of `sandbox` (of every sandbox: null) left
   * behind on `host` (`moka sandbox prune`), removed unless `dry`; `where`:
   * the project whose own sandbox it is, else the home folder.
   */
  async pruneImages(host: string, sandbox: unknown, dry: boolean, where?: string): Promise<{ images: OldImage[]; removed: string[] }> {
    const remote = host !== 'local'
    if (remote) await this.reach(checkHost(host))
    const name = sandbox === null ? null : checked(sandbox, 'sandbox')
    const cwd = where && !remote && isAbsolute(where) && existsSync(where) ? where : undefined
    return this.mokaOf(host).pruneImages(name, dry === true, cwd)
  }

  /** Restarts a session's moka between turns, to apply moka's config (`--load`: the conversation goes on). */
  async restart(id: string): Promise<void> {
    const entry = this.entry(id)
    return this.serialize(entry, async () => {
      if (entry.session.status === 'idle') await this.relaunch(entry)
      else if (!['stopped', 'crashed'].includes(entry.session.status)) throw new Error('a session restarts between turns')
    })
  }

  /** Closes a running moka and starts it again (its background commands die with it). */
  private async relaunch(entry: Entry): Promise<void> {
    await entry.session.close()
    await this.launch(entry).catch(() => {})
  }

  /** Stops the session's running turn, if any (also while it waits for the user). */
  async stop(id: string): Promise<void> {
    const { session } = this.entry(id)
    if (inTurn(session.status)) await session.stop()
  }

  /** Stops the session's command `call` (a background one); the turn, if any, goes on. */
  async kill(id: string, call: string): Promise<void> {
    await this.entry(id).session.kill(text(call, 'tool call id'))
  }

  /** Approves a tool call that waits for approval. */
  async approve(id: string, call: string): Promise<void> {
    await this.entry(id).session.approve(text(call, 'tool call id'))
  }

  /** Denies a tool call that waits for approval; `reason` reaches the model. */
  async deny(id: string, call: string, reason = ''): Promise<void> {
    await this.entry(id).session.deny(text(call, 'tool call id'), text(reason, 'reason', true))
  }

  /** Answers the waiting questions; null dismisses them. */
  async answer(id: string, answers: unknown): Promise<void> {
    await this.entry(id).session.answer(checkAnswers(answers))
  }

  /**
   * The session the user is looking at (on screen, the window focused), or
   * null. It is seen: no attention is called for it while it stays so.
   */
  view(id: string | null): void {
    this.viewing = typeof id === 'string' && this.entries.has(id) ? id : null
    const entry = this.viewing ? this.entries.get(this.viewing) : undefined
    if (entry && unseen(entry.meta)) {
      entry.meta.seen = new Date().toISOString()
      this.later(this.save(entry), 'save session')
      this.emit('session', this.info(entry))
    }
  }

  /** The sessions that need the user: waiting for them, or ended unseen. */
  needsYou(): SessionInfo[] {
    return this.list().filter((info) => info.unseen || info.status === 'approval' || info.status === 'question')
  }

  /**
   * Closes every moka: each stops, saves and exits. `stopSandboxes`: then
   * the containers of the sandboxes this run used stop (the user's choice;
   * else each stops by itself, 10 minutes after its last use).
   */
  async close(stopSandboxes = false): Promise<void> {
    this.closed = true
    this.terminals.closeAll()
    await Promise.all([
      ...[...this.entries.values()].map(async (entry) => {
        await entry.session.close()
        await entry.queue?.catch(() => {})
      }),
    ])
    // What the last events started (a session's file written, a setup turn's end) finishes first.
    await Promise.all(this.pending)
    // Before the remote hosts are let go: their sandboxes are stopped through them.
    if (stopSandboxes) await this.stopUsed()
    for (const { moka, idle } of this.remotes.values()) {
      clearTimeout(idle)
      moka.close()
    }
  }

  /** Where session `id`'s conversation is (moka writes it), on its host. */
  conversation(id: string): string {
    const entry = this.entry(id)
    return this.storeOf(entry.host).conversation(entry.id)
  }

  private add(id: string, meta: SessionMeta): Entry {
    const host = meta.project.host
    const session = new Session({
      moka: this.mokaOf(host),
      cwd: meta.project.path,
      settings: meta.settings,
      save: this.storeOf(host).conversation(id),
    })
    // Saved before the seen date existed: as seen (no wall of news).
    meta.seen ??= meta.ended ?? meta.updated
    if (meta.setup && !Array.isArray(meta.setup.changes)) meta.setup.changes = []
    const entry: Entry = { id, host, session, meta, activity: null, status: session.status, background: new Set() }
    this.entries.set(id, entry)
    session.on('event', (numbered) => {
      this.emit('event', id, numbered)
      // What happened before (read back from the file) is history, not news.
      if (entry.replaying) return
      const { event } = numbered
      if (session.status !== 'stopped') this.track(entry, activityAfter(entry.activity, event))
      this.trackBackground(entry, event)
      if (event.type === 'Ready') {
        this.use(meta.project, event.sandbox)
        // A restart keeps what moka chose, even if moka's defaults change since.
        Object.assign(meta.settings, {
          server: event.server,
          model: event.model,
          effort: event.effort ?? undefined,
          role: event.role,
          sandbox: event.sandbox,
        } satisfies Settings)
        this.later(this.save(entry), 'save session')
      } else if (event.type === 'TurnEnded') {
        meta.lastOutcome = event.outcome
        meta.updated = new Date().toISOString()
        // Stopped by the user: nothing to call them for, nothing new.
        if (event.outcome !== 'stopped') this.ended(entry, event.outcome)
        this.later(this.save(entry), 'save session')
        if (meta.setup) this.later(this.endSetupTurn(entry), 'end of a setup turn')
      }
    })
    session.on('status', () => {
      const before = entry.status
      entry.status = session.status
      if (session.status !== before) {
        if (session.status === 'approval' || session.status === 'question') this.call(entry, session.status)
        // moka died by itself (a closed one is `stopped`).
        if (session.status === 'crashed') {
          entry.meta.lastOutcome = 'failed'
          this.ended(entry, 'failed')
          // Its folder may be gone (moka died as the app closed): no harm, but traced.
          this.later(this.save(entry), 'save session')
        }
      }
      this.emit('session', this.info(entry))
    })
    return entry
  }

  /** Calls the user for a session, unless they are looking at it. */
  private call(entry: Entry, why: Attention): void {
    if (entry.deleted || entry.id === this.viewing) return
    this.emit('attention', this.info(entry), why)
  }

  /** A turn ended (or moka died): new, unless the user is looking at it; then they are called. */
  private ended(entry: Entry, why: 'done' | 'failed'): void {
    const now = new Date().toISOString()
    entry.meta.ended = now
    if (entry.id === this.viewing) entry.meta.seen = now
    this.call(entry, why)
  }

  /** Its background commands, as they start and end (a new moka: none). */
  private trackBackground(entry: Entry, event: SessionEvent): void {
    const before = entry.background.size
    if (event.type === 'ToolResult' && backgroundJob(event.name, event.output)) entry.background.add(event.id)
    else if (event.type === 'BackgroundEnded') entry.background.delete(event.id)
    else if (event.type === 'Ready' || event.type === 'Failure') entry.background.clear()
    if (entry.background.size !== before) this.emit('session', this.info(entry))
  }

  /** Tells the window when what a turn is doing changes. */
  private track(entry: Entry, activity: Activity | null): void {
    if (JSON.stringify(activity) === JSON.stringify(entry.activity)) return
    entry.activity = activity
    this.emit('session', this.info(entry))
  }

  /** Starts the session's moka, once however many ask at the same time (`entry.starting` meanwhile). */
  /** Work started by an event, not awaited by it: traced when it fails, waited for by `close`. */
  private later(work: Promise<unknown>, what: string): void {
    const done = work.catch(logged(what)).finally(() => this.pending.delete(done))
    this.pending.add(done)
  }

  private launch(entry: Entry): Promise<unknown> {
    // Closed (the app quits): no moka starts again (a relaunch under way).
    if (this.closed) return Promise.reject(new Error('mokaccino is closing'))
    entry.starting ??= this.start(entry).finally(() => (entry.starting = undefined))
    return entry.starting
  }

  /** Starts the session's moka if it is not running; false if it could not (a Failure says why). */
  private async running(entry: Entry): Promise<boolean> {
    await this.restore(entry)
    if (entry.session.status === 'stopped' || entry.session.status === 'crashed') void this.launch(entry).catch(() => {})
    return !entry.starting || (await entry.starting.then(() => true, () => false))
  }

  private async start(entry: Entry): Promise<void> {
    // The setup role as this version of mokaccino writes it (it may be older, or gone).
    if (entry.meta.setup) await this.prepareSetup()
    entry.config = this.config
    entry.outdated = false
    const file = this.storeOf(entry.host).conversation(entry.id)
    const exists = (await this.mokaOf(entry.host).readFile(file)) !== undefined
    await entry.session.start(exists ? file : undefined)
  }

  /** History changes between turns only. */
  private between(entry: Entry): void {
    if (!betweenTurns(entry.session.status)) {
      throw new Error('the conversation changes between turns')
    }
  }

  /** The cut conversation, read back from the file moka just saved, replaces the session's events. */
  private async reread(entry: Entry): Promise<void> {
    const events = (await this.mokaOf(entry.host).replay(this.storeOf(entry.host).conversation(entry.id))) ?? []
    entry.replaying = true
    try {
      entry.session.reset(events)
    } finally {
      entry.replaying = false
    }
  }

  /** Reads the conversation file into the session's events, once. */
  private restore(entry: Entry): Promise<void> {
    entry.restored ??= (async () => {
      let events: SessionEvent[] | undefined
      try {
        events = await this.mokaOf(entry.host).replay(this.storeOf(entry.host).conversation(entry.id))
      } catch (error) {
        events = [{ v: EVENT_SCHEMA, type: 'Failure', message: `could not read the conversation: ${(error as Error).message}` }]
      }
      if (events === undefined) return
      entry.replaying = true
      try {
        entry.session.restore(events)
      } finally {
        entry.replaying = false
      }
    })()
    return entry.restored
  }

  /** Notes the sandboxes as a setup turn starts (once per turn: steering keeps the first). */
  private async beginSetupTurn(entry: Entry): Promise<void> {
    // Unknown (moka or the host did not answer): the turn's end compares nothing. An empty state
    // would make every file new, and copy a host's whole, maybe older, folder over this machine's.
    entry.before = sandboxState(this.mokaOf(entry.host), entry.meta.project.path).catch(() => undefined)
    await entry.before
  }

  /**
   * A setup turn ended: the sandboxes it added, changed or removed, with what
   * `moka check` finds in them, go in the session's changes (which sandbox its tab is). On a
   * remote host, the files the turn changed there are copied back to this
   * machine's config, which every host gets.
   */
  private async endSetupTurn(entry: Entry): Promise<void> {
    const before = await entry.before
    entry.before = undefined
    const setup = entry.meta.setup
    if (!before || !setup) return
    const moka = this.mokaOf(entry.host)
    const after = await sandboxState(moka, entry.meta.project.path).catch(() => undefined)
    if (!after) return
    const { touched, changed } = turnChanges(before, after)
    if (!changed.length) return
    if (entry.host !== 'local') {
      const folder = this.moka.configFolder()
      if (folder) await pullSandboxes(folder, touched, after.files)
    }
    const { problems } = await moka.check(entry.meta.project.path).catch((error: unknown) => (logged('moka check')(error), { problems: [] }))
    recordChanges(setup, changed, before, after, entry.host, problems)
    await this.save(entry)
    this.sandboxesChanged(changed)
  }

  /** A new session's number in `project`: one more than the highest of its sessions (numbers never come back while a higher one is there). */
  private nextNumber(project: Project): number {
    let highest = 0
    for (const { meta } of this.entries.values()) if (same(meta.project, project)) highest = Math.max(highest, meta.number ?? 0)
    return highest + 1
  }

  private async titleFromConversation(entry: Entry): Promise<void> {
    await this.restore(entry)
    const first = entry.session.since().find(({ event }) => event.type === 'User')
    if (first?.event.type === 'User') entry.meta.title = titleOf(first.event.text)
  }

  private async save(entry: Entry): Promise<void> {
    if (entry.deleted) return
    if (!entry.empty) {
      // One write at a time, each with the latest meta; a delete waits for them.
      const write = (entry.writing ?? Promise.resolve()).then(() =>
        entry.deleted ? undefined : this.storeOf(entry.host).saveSession(entry.id, entry.meta),
      )
      entry.writing = write.catch(() => {})
      await write
    }
    this.emit('session', this.info(entry))
  }

  /** Serializes state-changing operations on one session so concurrent calls never interleave. */
  private serialize<T>(entry: Entry, work: () => Promise<T>): Promise<T> {
    const prev = entry.queue ?? Promise.resolve()
    const run = prev.then(() => {
      if (entry.deleted) throw new Error('no such session')
      return work()
    })
    entry.queue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  private entry(id: string): Entry {
    const entry = typeof id === 'string' ? this.entries.get(id) : undefined
    if (!entry) throw new Error('no such session')
    return entry
  }

  private stale(entry: Entry): boolean {
    return (
      !['stopped', 'crashed'].includes(entry.session.status) &&
      ((entry.config ?? this.config) < this.config || !!entry.outdated)
    )
  }

  private info(entry: Entry): SessionInfo {
    const { id, session, meta } = entry
    return {
      id,
      project: meta.project,
      title: meta.title ?? (meta.number ? `Chat #${meta.number}` : ''),
      status: entry.startingSandbox && betweenTurns(session.status) ? 'starting' : session.status,
      lastOutcome: session.lastOutcome ?? meta.lastOutcome,
      settings: { ...meta.settings },
      activity: entry.activity,
      background: ['stopped', 'crashed'].includes(session.status) ? 0 : entry.background.size,
      unseen: unseen(entry.meta),
      stale: this.stale(entry),
      created: meta.created,
      updated: meta.updated,
      ...(meta.setup && { setup: structuredClone(meta.setup) }),
    }
  }
}

/** What a turn is doing after `event`: the latest of thinking, writing, a tool, compacting. */
function activityAfter(current: Activity | null, event: SessionEvent): Activity | null {
  switch (event.type) {
    case 'Start':
    case 'Reasoning':
    case 'ToolResult':
      return { doing: 'thinking' }
    case 'Token':
      return { doing: 'writing' }
    case 'ToolStarted':
      return { doing: 'tool', tool: event.name }
    case 'CompactionStarted':
      return { doing: 'compacting' }
    case 'TurnEnded':
    case 'Failure':
      return null
    default:
      return current
  }
}

function same(a: Project, b: Project): boolean {
  return a.host === b.host && a.path === b.path
}

/** A path of mokaccino's moka config that `MOKA_FILES` may touch: a sandbox file (or its folder). */
function sandboxPath(value: unknown, folder = false): string {
  if (
    typeof value !== 'string' ||
    !(folder ? SANDBOX_DIR : SANDBOX_FILE).test(value) ||
    value.split('/').some((part) => part === '.' || part === '..')
  ) {
    throw new Error('outside sandboxes')
  }
  return value
}

/** The sandbox a changed file belongs to (`sandboxes/box.toml`, `box.Containerfile` → `box`). */
function sandboxName(path: string): string {
  const file = path.slice(path.lastIndexOf('/') + 1)
  const stem = file.endsWith('.toml') ? file.slice(0, -5) : file
  return stem.split('.')[0] || stem
}

/** A change to moka's config limited to its sandboxes (never servers, roles or the rest). */
function sandboxChange(change: FileChange): FileChange {
  switch (change.op) {
    case 'create':
    case 'delete':
    case 'save':
      sandboxPath(change.path)
      break
    case 'move':
      sandboxPath(change.from)
      sandboxPath(change.to)
      break
    case 'copy':
      sandboxPath(change.from)
      sandboxPath(change.into, true)
      break
    case 'add':
      sandboxPath(change.into ? `${change.into}/${change.name}` : change.name)
      break
  }
  return change
}

/** A title from a message: its first line, cut at a word. */
function titleOf(message: string): string {
  const line = message.trim().split('\n')[0]!.replace(/\s+/g, ' ')
  if (line.length <= TITLE) return line
  const cut = line.slice(0, TITLE)
  const space = cut.lastIndexOf(' ')
  return `${space > 40 ? cut.slice(0, space) : cut}…`
}

/** Why a message was not taken: its chat's moka could not start (the chat says why). */
const NOT_STARTED = 'not sent: moka could not start'

/** Its last turn ended after the user last looked at it. */
function unseen(meta: SessionMeta): boolean {
  return !!meta.ended && meta.ended > (meta.seen ?? '')
}

/** A row of `moka list sandboxes --json` as its image (an older moka: whether it is there, only). */
function sandboxImage(row: Record<string, unknown>): SandboxImage {
  const number = (key: string) => (typeof row[key] === 'number' && Number.isFinite(row[key]) ? (row[key] as number) : undefined)
  const size = number('image_size')
  const created = number('image_created')
  return {
    present: row['image_present'] === true,
    ...(size !== undefined && { size }),
    ...(created !== undefined && { created: Math.round(created * 1000) }),
    ...(typeof row['build_stale'] === 'boolean' && { stale: row['build_stale'] }),
  }
}
