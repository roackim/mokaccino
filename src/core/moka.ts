/**
 * A machine where projects live, as the core uses it: moka run there, and
 * the projects' files, git, terminals and moka's config folder there.
 * `Moka` is this machine; `RemoteMoka` (remote.ts) an ssh host, the same
 * methods over ssh and the helper script. The core picks one by the
 * project's host (`Core.mokaOf`) and has no other local/remote branch for
 * them (design_base.md: remote hosts).
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { access, constants, readdir, readFile, rm } from 'node:fs/promises'
import { delimiter, join } from 'node:path'
import type { ConfigProblem, OldImage, SandboxAction, SandboxContainer, SandboxRun, SandboxType, SessionEvent } from '../shared'
import { replayEvents } from './replay'
import { localBring, localFolders, localBytes, localChange, localEntries, localFiles, localGit, type DirEntry, type FileBytes, type FileChange } from './project-files'

/** Each sandbox backend's program. */
export const BACKEND_PROGRAMS: Record<SandboxType, string> = { bubblewrap: 'bwrap', podman: 'podman', docker: 'docker' }

/**
 * Which moka runs (FOUNDATIONAL_DECISIONS.md, "a .deb that carries its own
 * moka"): `MOKA` (a path: development against moka's repo), else
 * mokaccino's own, `launcher` (scripts/bundle-moka.sh), run isolated by the
 * system's python3, else none given: `moka` on the PATH.
 */
export function mokaCommand(launcher: string, env: NodeJS.ProcessEnv = process.env): string[] | undefined {
  if (env['MOKA']) return [env['MOKA']]
  if (!existsSync(launcher)) return undefined
  return [python(), '-I', launcher]
}

/** The system's python3, as moka's launcher runs it. */
const python = (): string => (existsSync('/usr/bin/python3') ? '/usr/bin/python3' : 'python3')

/** A terminal's environment: the user's, without what mokaccino sets for itself or for moka. */
function terminalEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !/^(ELECTRON_|MOKACCINO_|CHROME_)/.test(name) && name !== 'MOKA_CONFIG_DIR'),
  )
}

export interface MokaOptions {
  /** The moka executable and any arguments before the command. Default: `moka` on the PATH. */
  command?: string[]
  /** The environment moka runs with. Default: this process's. */
  env?: NodeJS.ProcessEnv
  /** Moves a full path to the system's trash (the file tree's delete); none: deleted for good. */
  trash?: (full: string) => Promise<void>
  /** The terminal relay (scripts/terminal.py, `terminal` in the bundle); none: no terminal. */
  terminal?: string
}

/** What `moka check --json` says. */
export interface MokaCheck {
  ok: boolean
  notes: string[]
  problems: ConfigProblem[]
}

/** How long a project's sandbox is taken as read (ms): one change is seen within it. */
const SANDBOX_KEPT = 10_000
/** The longest `moka project` may take (ms). */
const PROJECT_TIME = 60_000
/** How long `moka sandbox status` may take (it asks the runtime), and an action (a container started: its image may be pulled). */
const STATUS_TIME = 30_000
const ACT_TIME = 300_000

/** `moka sandbox status --json`'s answer, checked. */
function readSandboxRuns(text: string): SandboxRun[] {
  const data = JSON.parse(text) as { sandboxes?: unknown }
  if (!Array.isArray(data.sandboxes)) throw new Error('moka sandbox status: not understood')
  return data.sandboxes.flatMap((one: unknown): SandboxRun[] => {
    if (typeof one !== 'object' || one === null) return []
    const item = one as Record<string, unknown>
    if (typeof item['name'] !== 'string' || typeof item['type'] !== 'string') return []
    const containers = (Array.isArray(item['containers']) ? item['containers'] : []).flatMap((box: unknown): SandboxContainer[] => {
      if (typeof box !== 'object' || box === null) return []
      const one = box as Record<string, unknown>
      return [{
        name: String(one['name'] ?? ''),
        running: one['running'] === true,
        current: one['current'] === true,
        started: typeof one['started'] === 'string' ? one['started'] : '',
        ports: Array.isArray(one['ports']) ? one['ports'].filter((port): port is string => typeof port === 'string') : [],
      }]
    })
    return [{ name: item['name'], type: item['type'], containers }]
  })
}

/** `moka sandbox prune --json`'s answer, checked (times in ms). */
export function readPrune(text: string): { images: OldImage[]; removed: string[] } {
  const data = JSON.parse(text) as { images?: unknown; removed?: unknown }
  const images = (Array.isArray(data.images) ? data.images : []).flatMap((one: unknown): OldImage[] => {
    const item = one as Record<string, unknown> | null
    if (!item || typeof item['id'] !== 'string') return []
    return [{
      id: item['id'],
      sandbox: String(item['sandbox'] ?? ''),
      runtime: String(item['runtime'] ?? ''),
      ...(typeof item['size'] === 'number' && { size: item['size'] }),
      ...(typeof item['created'] === 'number' && { created: Math.round(item['created'] * 1000) }),
    }]
  })
  const removed = Array.isArray(data.removed) ? data.removed.filter((one): one is string => typeof one === 'string') : []
  return { images, removed }
}

/** The last line of what moka said on stderr, its `moka: ` left out. */
/** `moka list models --json`'s rows, read: each model and its server (`default`: moka's default one). */
export function listedModels(items: unknown[]): { server: string; name: string; default?: true }[] {
  return items.flatMap((item) => {
    const one = item as { server?: unknown; name?: unknown; default?: unknown } | null
    return typeof one?.server === 'string' && typeof one.name === 'string'
      ? [{ server: one.server, name: one.name, ...(one.default === true ? { default: true as const } : {}) }]
      : []
  })
}

/** A program's last line on stderr, its name (`moka: `, the bundle's `start: `) dropped: why it failed. */
export const lastLine = (stderr: string): string => stderr.trim().split('\n').at(-1)?.replace(/^(moka|start): /, '') ?? ''

export class Moka {
  readonly command: readonly string[]
  private environment: NodeJS.ProcessEnv
  private readonly sandboxes = new Map<string, { sandbox: string | null; at: number }>()
  private gate: Promise<void> = Promise.resolve()
  private readonly trash?: (full: string) => Promise<void>
  private readonly relay?: string

  constructor(options: MokaOptions = {}) {
    this.command = options.command?.length ? options.command : ['moka']
    this.environment = options.env ?? process.env
    this.trash = options.trash
    this.relay = options.terminal
  }

  /**
   * A login shell in a pty of `cols` x `rows`, in `cwd`, through the relay
   * (scripts/terminal.py): its stdout is what the terminal shows, its stdin
   * takes frames (`terminalFrame`). `sandbox`: a shell in that sandbox
   * instead (`moka shell`), as its tools run.
   */
  async terminal(cwd: string, cols: number, rows: number, sandbox?: string): Promise<ChildProcessWithoutNullStreams> {
    await this.ready()
    if (!this.relay || !existsSync(this.relay)) throw new Error('no terminal: build the bundle (npm run moka)')
    const size = [String(cols), String(rows)]
    if (sandbox === undefined) return spawn(python(), ['-I', this.relay, ...size], { cwd, env: terminalEnv(this.env), stdio: 'pipe' })
    return spawn(python(), ['-I', this.relay, ...size, ...this.command, 'shell', `--sandbox=${sandbox}`], { cwd, env: this.env, stdio: 'pipe' })
  }

  get env(): NodeJS.ProcessEnv {
    return this.environment
  }

  /**
   * No moka starts until `until` settles; then with `env` (what it resolves
   * to), when it gives one. The app waits so for its startup: the shell's
   * environment, the config folder chosen.
   */
  hold(until: Promise<NodeJS.ProcessEnv | undefined>): void {
    this.gate = until.then(
      (env) => {
        if (env) this.environment = env
      },
      () => undefined,
    )
  }

  /** The folders in a folder of this machine (the folder pickers); `path` resolved, `~` by default. */
  folders(path = '~'): Promise<{ path: string; folders: string[] }> {
    return localFolders(path, homedir())
  }

  /** The home folder where moka runs, as a `cwd`. */
  protected homeFolder(): string {
    return homedir()
  }

  /** Settles once moka may start (see `hold`). */
  ready(): Promise<void> {
    return this.gate
  }

  /** Reads a file where moka runs (its conversation files); undefined when there is none. */
  async readFile(path: string): Promise<string | undefined> {
    try {
      return await readFile(path, 'utf8')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
      throw error
    }
  }

  /** moka's config folder where moka runs (`MOKA_CONFIG_DIR`); undefined: moka's own default. */
  configFolder(): string | undefined {
    return this.env['MOKA_CONFIG_DIR'] || undefined
  }

  /**
   * The files of the global sandboxes folder where moka runs, with their
   * text, by name (`box.toml`, `box.Containerfile`…); none without a folder.
   */
  async sandboxFiles(): Promise<Record<string, string>> {
    await this.ready()
    const folder = this.configFolder()
    if (!folder) return {}
    const files: Record<string, string> = {}
    const names = await readdir(join(folder, 'sandboxes'), { withFileTypes: true }).catch(() => [])
    for (const entry of names) {
      if (!entry.isFile() || entry.name.endsWith('.tmp')) continue
      const text = await readFile(join(folder, 'sandboxes', entry.name), 'utf8').catch(() => undefined)
      if (text !== undefined) files[entry.name] = text
    }
    return files
  }

  /** Which sandbox backends are installed where moka runs (their program on moka's PATH). */
  async backends(): Promise<Record<SandboxType, boolean>> {
    await this.ready()
    const path = (this.env['PATH'] ?? '').split(delimiter).filter(Boolean)
    const found = async (program: string) => {
      for (const folder of path) {
        if (await access(join(folder, program), constants.X_OK).then(() => true, () => false)) return true
      }
      return false
    }
    const entries = await Promise.all(
      Object.entries(BACKEND_PROGRAMS).map(async ([type, program]) => [type, await found(program)] as const),
    )
    return Object.fromEntries(entries) as Record<SandboxType, boolean>
  }

  /** A folder of a project where moka runs, its entries (read only, never outside `root`). */
  async projectEntries(root: string, path: string): Promise<DirEntry[]> {
    return localEntries(root, path)
  }

  /**
   * A project's files where moka runs, relative (quick open; at most
   * `FILES_LIMIT`): git's (as `projectGit`), else a walk.
   */
  async projectFiles(root: string): Promise<string[]> {
    await this.ready()
    return this.bareFiles(root)
  }

  /** The files with git on the host (against an isolated GIT_DIR shim), else a walk. */
  protected bareFiles(root: string): Promise<string[]> {
    return localFiles(root, this.env)
  }

  /** A file of a project where moka runs: its bytes, unless too big (never outside `root`). */
  async projectBytes(root: string, path: string, limit?: number): Promise<FileBytes> {
    return localBytes(root, path, limit)
  }

  /** A file operation in a project where moka runs (never outside `root`, nothing overwritten): the path it made. */
  async projectChange(root: string, change: FileChange): Promise<string> {
    return localChange(root, change, this.trash)
  }

  /** A file or folder of this machine copied into a project where moka runs, in `into`, under a free name: the path made. */
  async projectBring(root: string, into: string, full: string): Promise<string> {
    return localBring(root, into, full)
  }

  /**
   * git in a project where moka runs (status, diff, show): its output; null
   * when not a repository. On the project's machine, against an isolated
   * GIT_DIR shim, whether the project has a sandbox or not
   * (FOUNDATIONAL_DECISIONS.md, 2026-12-16): git never opens the repository's
   * `.git/config` (a sandboxed agent can write it), and a call costs git's own
   * few ms. Through moka, in the sandbox's container, it cost 0.15 to 0.3 s
   * each, and protected nothing more: a stopped container already fell back to
   * this.
   */
  async projectGit(root: string, args: string[]): Promise<string | null> {
    await this.ready()
    return this.bareGit(root, args)
  }

  /** git on the machine, against an isolated GIT_DIR shim. */
  protected bareGit(root: string, args: string[]): Promise<string | null> {
    return localGit(root, args, this.env)
  }

  /**
   * The project's sandbox, as moka keeps it (`moka project`: the active one,
   * which its sessions run in unless told otherwise); null: none. Read again
   * after `SANDBOX_KEPT` ms.
   */
  async projectSandbox(root: string): Promise<string | null> {
    await this.ready()
    const known = this.sandboxes.get(root)
    if (known && Date.now() - known.at < SANDBOX_KEPT) return known.sandbox
    const { code, stdout, stderr } = await this.runMoka(['project', '--json'], root, PROJECT_TIME)
    if (code !== 0) throw new Error(lastLine(stderr) || `moka project exited (${code})`)
    const sandbox = (JSON.parse(stdout) as { sandbox?: unknown }).sandbox
    const value = typeof sandbox === 'string' ? sandbox : null
    this.sandboxes.set(root, { sandbox: value, at: Date.now() })
    return value
  }

  /** A project's sandboxes (or one named) and their containers (`moka sandbox status`): running or not, current or outdated, ports. */
  async sandboxStatus(root: string, sandbox?: string): Promise<SandboxRun[]> {
    await this.ready()
    const args = ['sandbox', 'status', ...(sandbox === undefined ? [] : [sandbox]), '--json']
    const { code, stdout, stderr } = await this.runMoka(args, root, STATUS_TIME)
    if (code !== 0) throw new Error(lastLine(stderr) || `moka sandbox status exited (${code})`)
    return readSandboxRuns(stdout)
  }

  /** Starts, stops or restarts a project's sandbox (`moka sandbox`): a container's; nothing for bubblewrap. */
  async sandboxAct(root: string, sandbox: string, action: SandboxAction): Promise<void> {
    await this.ready()
    const { code, stderr } = await this.runMoka(['sandbox', action, sandbox], root, ACT_TIME)
    if (code !== 0) throw new Error(lastLine(stderr) || `moka sandbox ${action} exited (${code})`)
  }

  /**
   * The images rebuilds left behind (`moka sandbox prune --json`), of
   * `sandbox` or of every one (null), removed unless `dry`; `cwd`: the
   * project whose own sandbox it is (else the home folder: the global ones).
   */
  async pruneImages(sandbox: string | null, dry: boolean, cwd?: string): Promise<{ images: OldImage[]; removed: string[] }> {
    await this.ready()
    const args = ['sandbox', 'prune', ...(sandbox === null ? [] : [sandbox]), ...(dry ? ['--dry-run'] : []), '--json']
    const { code, stdout, stderr } = await this.runMoka(args, cwd ?? this.homeFolder(), ACT_TIME)
    if (code !== 0) throw new Error(lastLine(stderr) || `moka sandbox prune exited (${code})`)
    return readPrune(stdout)
  }

  /** Makes `sandbox` the project's (`moka project --sandbox`); null: none. */
  async setProjectSandbox(root: string, sandbox: string | null): Promise<void> {
    await this.ready()
    this.sandboxes.delete(root)
    const { code, stderr } = await this.runMoka(['project', ...(sandbox === null ? ['--no-sandbox'] : ['--sandbox', sandbox])], root, PROJECT_TIME)
    if (code !== 0) throw new Error(lastLine(stderr) || `moka project exited (${code})`)
  }

  /** Runs `moka <args>` in `cwd`, nothing on its input: what it said, and how it ended (null: killed after `time` ms). */
  /** Runs `moka <args>` in `cwd` to its end (killed after `time` ms, if given): what it wrote, its code. */
  private async runMoka(args: string[], cwd: string, time?: number): Promise<{ code: number | null; stdout: string; stderr: string }> {
    const child = this.spawn(args, cwd)
    child.stdin.on('error', () => {})
    child.stdin.end()
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', (text: string) => (stdout += text))
    child.stderr.setEncoding('utf8').on('data', (text: string) => (stderr += text))
    const timer = time === undefined ? undefined : setTimeout(() => child.kill('SIGKILL'), time)
    try {
      const code = await new Promise<number | null>((resolve, reject) => {
        child.once('error', reject)
        child.once('close', (code) => resolve(code))
      })
      return { code, stdout, stderr }
    } finally {
      clearTimeout(timer)
    }
  }

  /**
   * A conversation file where moka runs, as the events that drew it
   * (`moka replay`); undefined when there is none. Throws when it is not
   * one.
   */
  async replay(path: string): Promise<SessionEvent[] | undefined> {
    await this.ready()
    // Run from the home folder: the project's may be gone, its conversations kept.
    const { code, stdout, stderr } = await this.runMoka(['replay', path], this.homeFolder())
    if (code === 3) return undefined
    if (code !== 0) throw new Error(lastLine(stderr) || `moka replay exited (${code})`)
    return replayEvents(stdout)
  }

  /** Deletes a file where moka runs (a conversation); nothing when there is none. */
  async removeFile(path: string): Promise<void> {
    await rm(path, { force: true })
  }

  /**
   * Runs `moka list <args> --json` in `cwd`: the choices moka offers. moka
   * may list what it could and still fail (a server down): `error` says why.
   */
  async list(args: string[], cwd: string): Promise<{ items: unknown[]; error?: string }> {
    await this.ready()
    const { code, stdout, stderr } = await this.runMoka(['list', ...args, '--json'], cwd)
    let items: unknown[] = []
    try {
      const parsed: unknown = JSON.parse(stdout)
      if (Array.isArray(parsed)) items = parsed
    } catch {
      // nothing listed
    }
    return code === 0 ? { items } : { items, error: lastLine(stderr) || `moka list exited (${code})` }
  }

  /**
   * Runs `moka check --json` in `cwd`: moka creates what its config lacks,
   * then lists every problem in it (`file` relative to the config folder,
   * null when no file is to blame). Throws when moka cannot check at all.
   */
  async check(cwd: string): Promise<MokaCheck> {
    await this.ready()
    const { code, stdout, stderr } = await this.runMoka(['check', '--json'], cwd)
    try {
      const parsed = JSON.parse(stdout) as MokaCheck
      if (typeof parsed.ok === 'boolean' && Array.isArray(parsed.problems)) return parsed
    } catch {
      // below
    }
    throw new Error(lastLine(stderr) || `moka check exited (${code})`)
  }

  /** Starts `moka <args>` in `cwd`, with its three standard streams piped. */
  spawn(args: string[], cwd: string): ChildProcessWithoutNullStreams {
    const [executable, ...prefix] = this.command
    const child = spawn(executable!, [...prefix, ...args], { cwd, env: this.env, stdio: 'pipe' })
    child.stdin.on('error', () => {})
    return child
  }
}
