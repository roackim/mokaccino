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
import { rename, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { logged } from './log'
import { betweenTurns, CHOICE_KINDS, EVENT_SCHEMA, inTurn, IMAGE_MARKER, IMAGE_TYPES, projectKey, type PastedImage, type RemovedWhy } from '../shared'
import type {
  Activity,
  HostState,
  Answers,
  Attention,
  SessionEvent,
  ChoiceKind,
  Choices,
  NamedChoice,
  Project,
  SandboxChange,
  SandboxMachine,
  SessionInfo,
  Settings,
  SetupInfo,
} from '../shared'
import { mokaProjectKey, readRoles, writeConfigFile } from './moka-files'
import { GIT_STATUS, gitDiffArgs, localFolders, parseGitStatus, PDF_LIMIT, readChange, type DirEntry, type FileBytes, type GitState } from './project-files'
import { listedModels, type Moka } from './moka'
import { readConversation } from './reader'
import { checkHost, type RemoteMoka } from './remote'
import { Session, type Numbered } from './session'
import { SETUP_ROLE } from './setup-role'
import { HostStore, Store, type SessionMeta, type SessionStore } from './store'
import { Terminals } from './terminals'

export type { SessionInfo }

/** The longest message accepted from the window. */
export const MAX_PROMPT = 1024 * 1024
/** The longest title kept from a first message. */
const TITLE = 80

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
  /** Deleted: nothing more is written for it. */
  deleted?: boolean
  /** No message sent yet: kept in memory only, never written (an empty session is not kept). */
  empty?: boolean
  /** The writes of `session.json`, one after the other. */
  writing?: Promise<void>
  /** What the running turn is doing (sent with the session's info). */
  activity: Activity | null
  /** The config version its moka started with (`Core.config`). */
  config?: number
  /** A turn ended (or moka died) while the user was not looking at the session. */
  /** The status last told, to see what changed. */
  status: SessionInfo['status']
  /** Past events are being read back from the file: they change nothing (no call, no date, no settings). */
  replaying?: boolean
  /** A setup session's sandboxes as its running turn found them, to see what the turn changed. */
  before?: Promise<SandboxState | undefined>
  /** Its sandbox's files changed since its moka started: a restart applies them. */
  sandboxChanged?: boolean
}

/** Each sandbox as moka lists it, by name, and the global sandboxes folder's files (name: text). */
interface SandboxState {
  rows: Map<string, Record<string, unknown>>
  files: Record<string, string>
}

export interface CoreOptions {
  moka: Moka
  /** `XDG_STATE_HOME/mokaccino`. */
  stateDir: string
  /** Makes the sandbox setup role ready (written in moka's config), before a setup session starts. */
  prepareSetup?: () => Promise<void>
  /** moka on a remote host (`RemoteMoka`, with `moka` as its base); none: remote projects cannot run. */
  remote?: (host: string) => RemoteMoka
}

/** A remote host: its moka, its sessions' store, how it is reached. */
interface Host {
  moka: RemoteMoka
  store: HostStore
  state: HostState
  /** Its sessions being listed. */
  loading?: Promise<void>
}


export class Core extends EventEmitter<CoreEvents> {
  private readonly moka: Moka
  private readonly store: Store
  private readonly prepareSetup: () => Promise<void>
  private readonly remote?: (host: string) => RemoteMoka
  private readonly remotes = new Map<string, Host>()
  private readonly entries = new Map<string, Entry>()
  /** The settings last picked: a new session starts with them. */
  private last: Settings = {}
  private projectList: Project[] = []
  /** The session on screen in a focused window, if any. */
  private viewing: string | null = null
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
    if (host === 'local') return localFolders(where, homedir())
    return this.hostOf(checkHost(host)).moka.folders(where)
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
   * A new session in a project of the sidebar; moka starts on its first
   * message. It is written to disk only then: an empty session is not kept.
   */
  /**
   * A new session, with `settings` over the ones last picked. With no server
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
    // A new chat starts in its project's sandbox, when it has one (not one asked for, not a setup session).
    if (!setup && !('sandbox' in settings)) {
      const sandbox = await this.mokaOf(project.host).projectSandbox(project.path).catch(() => null)
      if (sandbox !== null) chosen.sandbox = sandbox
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

  /**
   * "Use it": the sandbox `name`, made by setup session `id`, becomes the
   * sandbox of the session it came from (between that one's turns); one it
   * already uses is restarted with it, to apply the change. Returns that
   * session's id.
   */
  async useSandbox(id: string, name: string): Promise<string> {
    const origin = this.entry(id).meta.setup?.origin
    if (!origin || !this.entries.has(origin)) throw new Error('the session it came from is gone')
    await this.configure(origin, { sandbox: checked(name, 'sandbox') })
    return origin
  }

  /** The session's events numbered above `after`; a past one's come from its file. */
  async since(id: string, after: number): Promise<Numbered[]> {
    const entry = this.entry(id)
    await this.restore(entry)
    return entry.session.since(after)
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
    const { session, meta } = entry
    // The window puts the message back: it would be lost otherwise.
    if (!(await this.running(entry))) throw new Error(NOT_STARTED)
    // A new turn (not steering): the sandboxes as they are, to compare at its end.
    if (meta.setup && session.status === 'idle') await this.beginSetupTurn(entry)
    if (!meta.title && !meta.number) meta.title = titleOf(message.replace(IMAGE_MARKER, 'image'))
    meta.updated = new Date().toISOString()
    entry.empty = false
    await this.save(entry)
    await session.prompt(message, attached)
  }

  /** A folder of the session's project (relative; '' the project itself): its entries, folders first. */
  async folder(where: unknown, path: string): Promise<DirEntry[]> {
    const { host, path: root } = this.placeOf(where)
    return this.mokaOf(host).projectEntries(root, String(path ?? ''))
  }

  /** A file of the session's project: its size and bytes (base64), unless over `READ_LIMIT`. */
  async bytes(where: unknown, path: string): Promise<FileBytes> {
    const { host, path: root } = this.placeOf(where)
    return this.mokaOf(host).projectBytes(root, String(path))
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
    const { host, path: root } = this.placeOf(where)
    return this.mokaOf(host).projectChange(root, readChange(change))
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
   * One file against the last commit (`git diff HEAD`), as a unified diff:
   * "" when it has not changed or git does not know it (untracked), null
   * when there is no repository or no commit yet.
   */
  async diff(where: unknown, path: string): Promise<string | null> {
    const { host, path: root } = this.placeOf(where)
    return this.mokaOf(host).projectGit(root, gitDiffArgs(String(path)))
  }

  /**
   * A project's sandbox (moka's active one, see `Moka.projectSandbox`):
   * where mokaccino's git runs, and new chats of it start; null: none.
   */
  async projectSandbox(where: unknown): Promise<string | null> {
    const project = this.knownProject(where)
    return this.mokaOf(project.host).projectSandbox(project.path)
  }

  /** Makes `sandbox` a project's sandbox; null: none (git then runs on its machine, bare). */
  async setProjectSandbox(where: unknown, sandbox: unknown): Promise<void> {
    const project = this.knownProject(where)
    await this.mokaOf(project.host).setProjectSandbox(project.path, sandbox === null ? null : checked(sandbox, 'sandbox'))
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
    this.between(entry)
    // All of it checked before the rewind: a refusal after it would leave the history cut.
    checkMessage(text, images)
    const from = checked(message, 'message id')
    if (!(await this.running(entry))) throw new Error(NOT_STARTED)
    await entry.session.rewind({ id: from })
    await this.reread(entry)
    await this.prompt(id, text, images)
  }

  /**
   * Asks the agent's questions again, between turns: the answer to the ask
   * call `call` and everything after go, and the turn resumes from the call.
   */
  async redo(id: string, call: string): Promise<void> {
    const entry = this.entry(id)
    this.between(entry)
    if (!(await this.running(entry))) return
    await entry.session.rewind({ call: checked(call, 'tool call id') })
    await this.reread(entry)
    if (entry.meta.setup) await this.beginSetupTurn(entry)
    await entry.session.resume()
  }

  /**
   * Compacts the conversation now, between turns, as moka's `/compact`: the
   * older turns become a summary; the transcript shows it as it streams.
   */
  async compact(id: string): Promise<void> {
    const entry = this.entry(id)
    this.between(entry)
    if (!(await this.running(entry))) return
    await entry.session.compact()
  }

  /** What moka offers for this session (`moka list <what> --json`, in its project). */
  async choices(where: unknown, what: ChoiceKind): Promise<Choices> {
    const { host, path: root } = this.placeOf(where)
    if (!CHOICE_KINDS.includes(what as ChoiceKind)) throw new Error('bad choice')
    const choices = await this.mokaOf(host).list([what], root)
    const folder = this.moka.env['MOKA_CONFIG_DIR']
    if (what !== 'roles' || !folder) return choices
    // moka does not list a role's color: read from the role files (mokaccino's own folder).
    const { roles } = await readRoles(folder)
    // The global roles' colors, then this project's own (they win, as in moka).
    const key = mokaProjectKey(root)
    const colors = new Map(
      [...roles.filter((role) => !role.scope), ...roles.filter((role) => role.scope === 'local' && role.project === key)].map((role) => [role.name, role.color]),
    )
    const items = choices.items.map((item) => {
      // A row of moka's, read: only one with a name gets a color.
      const name = (item as { name?: unknown } | null)?.name
      const color = typeof name === 'string' ? colors.get(name) : undefined
      return color && /^#[0-9a-fA-F]{6}$/.test(color) ? { ...(item as NamedChoice), color: color.toLowerCase() } : item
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
    if (entry.session.status !== 'idle') return
    await this.relaunch(entry)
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
      entry.sandboxChanged = true
      this.emit('session', this.info(entry))
    }
  }

  /**
   * What a machine says about the sandboxes (Settings › Sandboxes): its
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
    const images: Record<string, boolean | null> = {}
    for (const { items } of lists) {
      for (const item of items) {
        const row = item as Record<string, unknown>
        if (typeof row['name'] !== 'string') continue
        images[row['name']] = typeof row['image'] === 'string' && row['image'] ? row['image_present'] === true : null
      }
    }
    const folder = moka.configFolder()
    return { backends, images, ...(folder && { folder }) }
  }

  /** Restarts a session's moka between turns, to apply moka's config (`--load`: the conversation goes on). */
  async restart(id: string): Promise<void> {
    const entry = this.entry(id)
    if (entry.session.status === 'idle') await this.relaunch(entry)
    else if (!['stopped', 'crashed'].includes(entry.session.status)) throw new Error('a session restarts between turns')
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
      this.save(entry).catch(logged('save session'))
      this.emit('session', this.info(entry))
    }
  }

  /** The sessions that need the user: waiting for them, or ended unseen. */
  needsYou(): SessionInfo[] {
    return this.list().filter((info) => info.unseen || info.status === 'approval' || info.status === 'question')
  }

  /** Closes every moka: each stops, saves and exits. */
  async close(): Promise<void> {
    this.terminals.closeAll()
    await Promise.all([
      ...[...this.entries.values()].map(({ session }) => session.close()),
    ])
    for (const { moka } of this.remotes.values()) moka.close()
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
    const entry: Entry = { id, host, session, meta, activity: null, status: session.status }
    this.entries.set(id, entry)
    session.on('event', (numbered) => {
      this.emit('event', id, numbered)
      // What happened before (read back from the file) is history, not news.
      if (entry.replaying) return
      const { event } = numbered
      if (session.status !== 'stopped') this.track(entry, activityAfter(entry.activity, event))
      if (event.type === 'Ready') {
        // A restart keeps what moka chose, even if moka's defaults change since.
        Object.assign(meta.settings, {
          server: event.server,
          model: event.model,
          effort: event.effort ?? undefined,
          role: event.role,
          sandbox: event.sandbox,
        } satisfies Settings)
        this.save(entry).catch(logged('save session'))
      } else if (event.type === 'TurnEnded') {
        meta.lastOutcome = event.outcome
        meta.updated = new Date().toISOString()
        // Stopped by the user: nothing to call them for, nothing new.
        if (event.outcome !== 'stopped') this.ended(entry, event.outcome)
        this.save(entry).catch(logged('save session'))
        if (meta.setup) this.endSetupTurn(entry).catch(logged('end of a setup turn'))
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
          this.save(entry).catch(logged('save session'))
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

  /** Tells the window when what a turn is doing changes. */
  private track(entry: Entry, activity: Activity | null): void {
    if (JSON.stringify(activity) === JSON.stringify(entry.activity)) return
    entry.activity = activity
    this.emit('session', this.info(entry))
  }

  /** Starts the session's moka, once however many ask at the same time (`entry.starting` meanwhile). */
  private launch(entry: Entry): Promise<unknown> {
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
    entry.sandboxChanged = false
    await this.adoptSandbox(entry)
    const file = this.storeOf(entry.host).conversation(entry.id)
    const exists = (await this.mokaOf(entry.host).readFile(file)) !== undefined
    await entry.session.start(exists ? file : undefined)
  }

  /**
   * A session about to run in a sandbox, in a project with none: that
   * sandbox becomes the project's, so mokaccino's own git runs there too
   * (`Moka.projectGit`): the agent may have written `.git/config`. Not a
   * setup session (it runs on the host, writing moka's config). Failing,
   * the session still starts.
   */
  private async adoptSandbox(entry: Entry): Promise<void> {
    const sandbox = entry.meta.settings.sandbox
    if (entry.meta.setup || typeof sandbox !== 'string') return
    const moka = this.mokaOf(entry.host)
    const root = entry.meta.project.path
    if ((await moka.projectSandbox(root).catch(logged('project sandbox'))) === null) await moka.setProjectSandbox(root, sandbox).catch(logged('adopt a sandbox'))
  }

  /** History changes between turns only. */
  private between(entry: Entry): void {
    if (!betweenTurns(entry.session.status)) {
      throw new Error('the conversation changes between turns')
    }
  }

  /** The cut conversation, read back from the file moka just saved, replaces the session's events. */
  private async reread(entry: Entry): Promise<void> {
    const text = (await this.mokaOf(entry.host).readFile(this.storeOf(entry.host).conversation(entry.id))) ?? ''
    entry.replaying = true
    try {
      entry.session.reset(text ? readConversation(text) : [])
    } finally {
      entry.replaying = false
    }
  }

  /** Reads the conversation file into the session's events, once. */
  private restore(entry: Entry): Promise<void> {
    entry.restored ??= (async () => {
      const text = await this.mokaOf(entry.host).readFile(this.storeOf(entry.host).conversation(entry.id))
      if (text === undefined) return
      entry.replaying = true
      try {
        entry.session.restore(readConversation(text))
      } catch (error) {
        entry.session.restore([
          { v: EVENT_SCHEMA, type: 'Failure', message: `could not read the conversation: ${(error as Error).message}` },
        ])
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
    entry.before = this.sandboxState(entry).catch(() => undefined)
    await entry.before
  }

  /**
   * A setup turn ended: the sandboxes it added, changed or removed, with what
   * `moka check` finds in them, go in the session's changes (the card). On a
   * remote host, the files the turn changed there are copied back to this
   * machine's config, which every host gets.
   */
  private async endSetupTurn(entry: Entry): Promise<void> {
    const before = await entry.before
    entry.before = undefined
    const setup = entry.meta.setup
    if (!before || !setup) return
    const moka = this.mokaOf(entry.host)
    const after = await this.sandboxState(entry).catch(() => undefined)
    if (!after) return
    const touched = Object.keys({ ...before.files, ...after.files }).filter((file) => before.files[file] !== after.files[file])
    const owner = (file: string) => file.split('.')[0]!
    const changed = [
      ...new Set([
        ...touched.map(owner),
        ...[...new Set([...before.rows.keys(), ...after.rows.keys()])].filter(
          (name) => JSON.stringify(before.rows.get(name)) !== JSON.stringify(after.rows.get(name)),
        ),
      ]),
    ].filter(Boolean)
    if (!changed.length) return
    if (entry.host !== 'local') await this.pullSandboxes(touched, after.files)
    const { problems } = await moka.check(entry.meta.project.path).catch((error: unknown) => (logged('moka check')(error), { problems: [] }))
    const found = (name: string) =>
      problems.filter((problem) => problem.file === `sandboxes/${name}.toml`).map((problem) => problem.message)
    for (const name of changed) {
      const row = after.rows.get(name)
      const file = after.files[`${name}.toml`] !== undefined
      let change: SandboxChange | undefined
      if (row) {
        const image = typeof row['image'] === 'string' && row['image']
        change = {
          name,
          type: typeof row['type'] === 'string' ? row['type'] : undefined,
          description: typeof row['description'] === 'string' ? row['description'] : null,
          built: image ? row['image_present'] === true : null,
          host: entry.host,
          problems: found(name),
        }
      } else if (file) {
        // A file moka does not load.
        const why = found(name)
        change = { name, host: entry.host, problems: why.length ? why : ['moka does not load this sandbox'] }
      } else if (before.rows.has(name) || before.files[`${name}.toml`] !== undefined || setup.changes.some((known) => known.name === name)) {
        change = { name, removed: true, host: entry.host, problems: [] }
      }
      if (!change) continue
      const at = setup.changes.findIndex((known) => known.name === name)
      if (at >= 0) setup.changes[at] = change
      else setup.changes.push(change)
    }
    await this.save(entry)
    this.sandboxesChanged(changed)
  }

  /**
   * The sandbox files a remote setup turn changed on its host, written in
   * this machine's config (the one mokaccino sends everywhere); one gone
   * there is set aside here (`.removed`). Only what the turn touched: the
   * rest of this machine's config may be newer than the host's copy.
   */
  private async pullSandboxes(touched: string[], files: Record<string, string>): Promise<void> {
    const folder = this.moka.configFolder()
    if (!folder) return
    for (const name of touched) {
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) continue
      const text = files[name]
      if (text !== undefined) await writeConfigFile(folder, `sandboxes/${name}`, text)
      else await rename(join(folder, 'sandboxes', name), join(folder, 'sandboxes', `${name}.removed`)).catch(logged('set a sandbox aside'))
    }
  }

  /** The sandboxes moka lists for the session's project, and the global sandboxes folder's files, where it runs. */
  private async sandboxState(entry: Entry): Promise<SandboxState> {
    const moka = this.mokaOf(entry.host)
    // The files first: listing may send a host the config again (a save meanwhile), over what the turn wrote there.
    const files = await moka.sandboxFiles()
    const { items } = await moka.list(['sandboxes'], entry.meta.project.path)
    const rows = new Map<string, Record<string, unknown>>()
    for (const item of items) {
      const row = item as Record<string, unknown>
      if (typeof row['name'] === 'string') rows.set(row['name'], row)
    }
    // A backup is not a change of its own.
    for (const name of Object.keys(files)) if (/\.(bak|removed)$/.test(name)) delete files[name]
    return { rows, files }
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

  private entry(id: string): Entry {
    const entry = typeof id === 'string' ? this.entries.get(id) : undefined
    if (!entry) throw new Error('no such session')
    return entry
  }

  private info(entry: Entry): SessionInfo {
    const { id, session, meta } = entry
    return {
      id,
      project: meta.project,
      title: meta.title ?? (meta.number ? `Chat #${meta.number}` : ''),
      status: session.status,
      lastOutcome: session.lastOutcome ?? meta.lastOutcome,
      settings: { ...meta.settings },
      activity: entry.activity,
      unseen: unseen(entry.meta),
      stale:
        !['stopped', 'crashed'].includes(session.status) &&
        ((entry.config ?? this.config) < this.config || !!entry.sandboxChanged),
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

/** A title from a message: its first line, cut at a word. */
function titleOf(message: string): string {
  const line = message.trim().split('\n')[0]!.replace(/\s+/g, ' ')
  if (line.length <= TITLE) return line
  const cut = line.slice(0, TITLE)
  const space = cut.lastIndexOf(' ')
  return `${space > 40 ? cut.slice(0, space) : cut}…`
}

/** The most images one message takes, and the largest (base64 characters, about 30 MB of image). */
const MOST_IMAGES = 20
const LARGEST_IMAGE = 40 * 1024 * 1024

/** Why a message was not taken: its chat's moka could not start (the chat says why). */
const NOT_STARTED = 'not sent: moka could not start'

/** A message to send, checked (not empty, not too long, its images): the images that go with it. */
function checkMessage(message: unknown, images: unknown): PastedImage[] {
  if (typeof message !== 'string' || !message.trim()) throw new Error('empty message')
  if (message.length > MAX_PROMPT) throw new Error('message too long')
  return checkImages(images, message)
}

/** Pasted images, checked; only those whose marker is in `text` (moka would drop the others). */
function checkImages(value: unknown, text: string): PastedImage[] {
  if (!Array.isArray(value) || value.length > MOST_IMAGES) throw new Error('bad images')
  const marked = new Set([...text.matchAll(IMAGE_MARKER)].map((match) => Number(match[1])))
  return value
    .map((image: unknown): PastedImage => {
      const { n, name, mime, data } = (image ?? {}) as Record<string, unknown>
      if (
        typeof n !== 'number' ||
        !Number.isInteger(n) ||
        n < 1 ||
        typeof name !== 'string' ||
        name.length > 200 ||
        !IMAGE_TYPES.includes(mime as PastedImage['mime']) ||
        typeof data !== 'string' ||
        !data ||
        data.length > LARGEST_IMAGE ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
      ) {
        throw new Error('bad image')
      }
      return { n, name, mime: mime as PastedImage['mime'], data }
    })
    .filter((image) => marked.has(image.n))
}

function checked(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value || value.length > 200) throw new Error(`bad ${what}`)
  return value
}

function text(value: unknown, what: string, empty = false): string {
  if (typeof value !== 'string' || (!empty && !value) || value.length > MAX_PROMPT) {
    throw new Error(`bad ${what}`)
  }
  return value
}

/**
 * A settings change: any of server, model, effort, role (a name, or null for
 * moka's choice) and sandbox (a name, or null for none: tools on the host).
 */
function checkSettings(value: unknown): Settings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('bad settings')
  const change: Settings = {}
  for (const [key, setting] of Object.entries(value as Record<string, unknown>)) {
    if (!['server', 'model', 'effort', 'role', 'sandbox'].includes(key)) throw new Error(`unknown setting ${key}`)
    if (setting !== null && (typeof setting !== 'string' || !setting.trim() || setting.length > 200)) {
      throw new Error(`bad ${key}`)
    }
    if (key === 'sandbox') change.sandbox = setting as string | null
    else change[key as 'server'] = (setting as string | null) ?? undefined
  }
  if (change.model !== undefined && change.server === undefined) throw new Error('a model belongs to a server')
  return change
}

/** Answers as moka takes them: `{ id: { choices: string[], text: string } }`, or null. */
function checkAnswers(value: unknown): Answers | null {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('bad answers')
  const answers: Answers = {}
  for (const [id, answer] of Object.entries(value as Record<string, unknown>)) {
    const { choices, text: written } = (answer ?? {}) as { choices?: unknown; text?: unknown }
    if (!Array.isArray(choices) || !choices.every((choice) => typeof choice === 'string')) {
      throw new Error('bad answers')
    }
    answers[id] = { choices: choices as string[], text: text(written ?? '', 'answer', true) }
  }
  return answers
}

/** Its last turn ended after the user last looked at it. */
function unseen(meta: SessionMeta): boolean {
  return !!meta.ended && meta.ended > (meta.seen ?? '')
}
