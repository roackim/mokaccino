/**
 * moka on a remote host (FOUNDATIONAL_DECISIONS.md, "Remote projects over
 * SSH"): the same `Moka`, its commands and files reached through `ssh`.
 *
 * On the host, `~/.mokaccino-server/` holds mokaccino's own moka, one folder
 * per bundle (`<version>/`, installed on first use), moka's config as
 * mokaccino's (`config/`), and the sessions. Every command is
 * `python3 -I ~/.mokaccino-server/<version>/start`; what to do is its first
 * line of input (`scripts/remote-start.py`), so nothing is quoted for the
 * host's shell and the API keys are never on a command line or on disk.
 */
import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { parse, stringify } from 'smol-toml'
import type { SandboxType } from '../shared'
import { BACKEND_PROGRAMS, lastLine, Moka, type MokaOptions } from './moka'
import { FILES_LIMIT, READ_LIMIT, WALK_SKIPPED, relativeInside, sortEntries, type DirEntry, type FileBytes, type FileChange } from './project-files'
import { SETUP_ROLE, setupRoleToml } from './setup-role'

/** What mokaccino owns in moka's config folder, sent to the host (`OWNED` in remote-start.py). */
const SENT = ['servers.toml', 'context.toml', 'mcp.toml', 'roles', 'sandboxes'] as const
/** The files of moka's config that name environment variables (`$NAME`, `${NAME}`). */
const NAMING = ['servers.toml', 'mcp.toml']
const REFERENCE = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}|\$([A-Za-z_][A-Za-z0-9_]*)/g
/** One reference, without `/g`: safe to test a string with. */
const REFERENCE_ONE = new RegExp(REFERENCE.source)
/** Variables that describe a machine, not the user's setup: the host has its own. */
const MACHINE = new Set(['HOME', 'PATH', 'USER', 'LOGNAME', 'SHELL', 'PWD', 'OLDPWD', 'TMPDIR', 'TMP', 'TEMP', 'LANG', 'TERM', 'DISPLAY', 'WAYLAND_DISPLAY', 'HOSTNAME'])
const MACHINE_PREFIXES = ['XDG_', 'LC_', 'SSH_', 'DBUS_']
/** ssh's exit code when it failed itself (the command's own codes are below). */
const SSH_FAILED = 255
/** The bundle's files that are not sent (console scripts, bytecode, the build's notes). */
const SKIPPED = ['lib/bin', 'requirements.txt']

/** An ssh host as the user's `~/.ssh/config` names it (an alias, `user@host`): never an option. */
export function checkHost(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_.@-]{0,199}$/.test(value) || value === 'local') {
    throw new Error('bad host')
  }
  return value
}

export interface RemoteOptions extends MokaOptions {
  /** The ssh host. */
  host: string
  /** mokaccino's own moka on this machine (`build/moka`, `resources/moka`): moka, `start`, `lib/`. */
  bundle: string
  /** The ssh command. Default: `ssh` (tests: a fake one). */
  ssh?: string[]
  /**
   * The moka of this machine: its startup is waited for, and its
   * environment (the keys, `MOKA_CONFIG_DIR`) used, in place of `env`.
   */
  base?: Moka
}

/** What the host said when mokaccino first reached it. */
interface Hello {
  home: string
  python: number[]
  ok: boolean
  /** The host's login shell environment (null: it could not be read; moka gets ssh's bare one). */
  env: Record<string, string> | null
}

export class RemoteMoka extends Moka {
  readonly host: string
  private readonly bundle: string
  private readonly ssh: string[]
  private control?: string
  private controlPath?: string
  private readonly base?: Moka
  private master?: ChildProcess
  private connection?: Promise<void>
  private hello?: Hello
  private version?: string
  /** The values of the variables the config names, sent with each moka. */
  private keys: Record<string, string> = {}
  /** The config being sent, or sent, as it is now. */
  private sending?: Promise<void>

  constructor(options: RemoteOptions) {
    super(options)
    this.host = checkHost(options.host)
    this.bundle = options.bundle
    this.ssh = options.ssh?.length ? options.ssh : ['ssh']
    this.base = options.base
  }

  /** The host's home folder, once reached. */
  get home(): string | undefined {
    return this.hello?.home
  }

  override get env(): NodeJS.ProcessEnv {
    return this.base?.env ?? super.env
  }

  /** The app's startup, then the host: reached, moka installed there, the config sent. */
  override async ready(): Promise<void> {
    await this.reached()
    this.sending ??= this.sendConfig().catch((error: unknown) => {
      this.sending = undefined
      throw error
    })
    await this.sending
  }

  /** The app's startup, then the host reached and moka installed there; the config not (re)sent. */
  private async reached(): Promise<void> {
    await this.base?.ready()
    await super.ready()
    this.connection ??= this.connect().catch((error: unknown) => {
      this.connection = undefined
      throw error
    })
    await this.connection
  }

  /** A login shell on the host (or in its `sandbox`), in `cwd`, through the bundle's relay (`start`'s "terminal" op). */
  override async terminal(cwd: string, cols: number, rows: number, sandbox?: string): Promise<ChildProcessWithoutNullStreams> {
    if (sandbox === undefined) {
      await this.reached()
      const child = this.start()
      child.stdin.on('error', () => {})
      child.stdin.write(JSON.stringify({ op: 'terminal', cwd, cols, rows }) + '\n')
      return child
    }
    // In a sandbox: moka's, so its config there first; with the host's environment, never the API keys.
    await this.ready()
    const child = this.start()
    child.stdin.on('error', () => {})
    const env = this.hello?.env ?? {}
    child.stdin.write(JSON.stringify({ op: 'terminal', cwd, cols, rows, sandbox, env }) + '\n')
    return child
  }

  /** moka's config changed here: it is sent again before the next moka starts there. */
  configChanged(): void {
    this.sending = undefined
  }

  /** The helper takes `~` as the host's home. */
  protected override homeFolder(): string {
    return '~'
  }

  override spawn(args: string[], cwd: string): ChildProcessWithoutNullStreams {
    const child = this.start()
    child.stdin.on('error', () => {})
    // The host's login environment, the keys over it.
    const env = { ...this.hello?.env, ...this.keys }
    child.stdin.write(JSON.stringify({ op: 'moka', cwd, args, env }) + '\n')
    return child
  }

  override async readFile(path: string): Promise<string | undefined> {
    const { code, stdout, stderr } = await this.op({ op: 'read', path })
    if (code === 3) return undefined
    if (code !== 0) throw this.failure(stderr, code)
    return stdout
  }

  override async removeFile(path: string): Promise<void> {
    await this.must({ op: 'remove', path })
  }

  /** Writes a file on the host whole (aside, then renamed). */
  async writeFile(path: string, text: string): Promise<void> {
    await this.must({ op: 'write', path, text })
  }

  protected override async bareFiles(root: string): Promise<string[]> {
    return this.read(await this.must({ op: 'files', root, limit: FILES_LIMIT, skipped: WALK_SKIPPED, env: this.hello?.env }), isTexts, 'files')
  }

  override async projectEntries(root: string, path: string): Promise<DirEntry[]> {
    return sortEntries(this.read(await this.must({ op: 'entries', root, path: relativeInside(path) }), isEntries, 'entries'))
  }

  override async projectBytes(root: string, path: string, limit = READ_LIMIT): Promise<FileBytes> {
    // A line, then the file's bytes raw (not base64 in JSON: a big PDF would be held several times over).
    await this.ready()
    const child = this.start()
    const pieces: Buffer[] = []
    child.stdout.on('data', (piece: Buffer) => pieces.push(piece))
    const { code, stderr } = await this.run(child, JSON.stringify({ op: 'bytes', root, path: relativeInside(path), limit }) + '\n', true)
    if (code !== 0) throw this.failure(stderr, code)
    const all = Buffer.concat(pieces)
    pieces.length = 0
    const line = all.indexOf(10)
    const head = this.read(all.subarray(0, line).toString('utf8'), isBytesHead, 'bytes')
    return head.follows ? { size: head.size, data: all.subarray(line + 1).toString('base64') } : { size: head.size }
  }

  override async projectChange(root: string, change: FileChange): Promise<string> {
    if (change.op === 'delete' && change.trash) throw new Error('no trash here')
    return this.read(await this.must({ op: 'change', root, change }), isMade, 'change').path
  }

  /** Sent as a tar down the connection (`tar` here and there), unpacked there under a free name. */
  override async projectBring(root: string, into: string, full: string): Promise<string> {
    await this.ready()
    const child = this.start()
    child.stdin.on('error', () => {})
    const name = basename(full)
    child.stdin.write(JSON.stringify({ op: 'receive', root, into: relativeInside(into), name }) + '\n')
    const tar = spawn('tar', ['-c', '-f', '-', '-C', dirname(full), '--', name], { stdio: ['ignore', 'pipe', 'pipe'] })
    tar.stdout.pipe(child.stdin)
    // The host gave up: tar would wait forever on a pipe nobody reads.
    child.once('close', () => tar.kill())
    const [result, packed] = await Promise.all([this.run(child), this.run(tar, undefined, true)])
    if (packed.code !== 0 && result.code === 0) throw new Error(`could not read ${name}: ${packed.stderr.trim()}`)
    if (result.code !== 0) throw this.failure(result.stderr, result.code)
    return this.read(result.stdout, isMade, 'receive').path
  }

  protected override async bareGit(root: string, args: string[]): Promise<string | null> {
    return this.read(await this.must({ op: 'git', root, args, env: this.hello?.env }), isGitOut, 'git').out
  }

  /** The folders in a folder of the host (the folder explorer); `path` resolved, `~` by default. */
  override async folders(path = '~'): Promise<{ path: string; folders: string[] }> {
    return this.read(await this.must({ op: 'list', path }), isFolders, 'list')
  }

  /** moka's config folder on the host (mokaccino's, sent from here), once reached. */
  override configFolder(): string | undefined {
    return this.hello ? `${this.hello.home}/.mokaccino-server/config` : undefined
  }

  /** The files of the host's global sandboxes folder, with their text, by name. */
  override async sandboxFiles(): Promise<Record<string, string>> {
    // As they are there now: a config waiting to be sent would replace what a setup turn wrote.
    await this.reached()
    const { code, stdout, stderr } = await this.run(this.start(), JSON.stringify({ op: 'texts', path: 'config/sandboxes' }) + '\n')
    if (code !== 0) throw this.failure(stderr, code)
    return this.read(stdout, isTextsByName, 'texts')
  }

  /** Which sandbox backends are installed on the host (on its login shell's PATH). */
  override async backends(): Promise<Record<SandboxType, boolean>> {
    const found = this.read(await this.must({ op: 'which', programs: Object.values(BACKEND_PROGRAMS), env: this.hello?.env }), isFound, 'which')
    return Object.fromEntries(
      Object.entries(BACKEND_PROGRAMS).map(([type, program]) => [type, found[program] === true]),
    ) as Record<SandboxType, boolean>
  }

  /** Every session kept on the host: `session.json`'s text, by id. */
  async sessions(): Promise<Record<string, string>> {
    return this.read(await this.must({ op: 'sessions' }), isTextsByName, 'sessions')
  }

  /** Ends the shared connection. */
  close(): void {
    this.master?.kill()
    this.master = undefined
    this.connection = undefined
    this.sending = undefined
    if (this.control) {
      rmSync(this.control, { recursive: true, force: true })
      this.control = undefined
      this.controlPath = undefined
    }
  }

  /** One request to `start`, its output gathered. */
  private async op(request: Record<string, unknown>): Promise<{ code: number | null; stdout: string; stderr: string }> {
    await this.ready()
    return this.run(this.start(), JSON.stringify(request) + '\n')
  }

  private async must(request: Record<string, unknown>): Promise<string> {
    const { code, stdout, stderr } = await this.op(request)
    if (code !== 0) throw this.failure(stderr, code)
    return stdout
  }

  /** `start` on the host, its first line still to send. */
  private start(): ChildProcessWithoutNullStreams {
    if (!this.version) throw new Error(`${this.host} is not reached yet`)
    const child = this.remote(`python3 -I ~/.mokaccino-server/${this.version}/start`)
    child.stdin.on('error', () => {})
    return child
  }

  /** `command` run on the host by its shell (only mokaccino's own, fixed commands). */
  private remote(command: string, stdio: 'pipe' | 'master' = 'pipe'): ChildProcessWithoutNullStreams {
    if (!this.controlPath) throw new Error(`${this.host} is not reached yet`)
    const [executable, ...prefix] = this.ssh
    const options = [
      '-T',
      '-o', 'BatchMode=yes',
      '-o', `ControlPath=${this.controlPath}`,
      '-o', 'ServerAliveInterval=15',
      '-o', 'ServerAliveCountMax=3',
    ]
    if (stdio === 'master') options.push('-M', '-N', '-o', 'ControlMaster=yes', '-o', 'ControlPersist=no')
    else options.push('-o', 'ControlMaster=no')
    const args = [...prefix, ...options, '--', this.host, ...(command ? [command] : [])]
    return spawn(executable!, args, { env: this.env, stdio: 'pipe' })
  }

  /**
   * Reaches the host: one shared connection (later commands go through it,
   * or connect on their own while it comes up), moka installed if this
   * bundle is not there yet, and a python3 recent enough.
   */
  private async connect(): Promise<void> {
    this.version ??= await bundleVersion(this.bundle)
    this.openMaster()
    let hello = await this.run(this.start(), '{"op":"hello"}\n')
    // 255: ssh's own failure (not reached, refused): nothing to install.
    if (hello.code !== 0 && hello.code !== SSH_FAILED) {
      await this.install()
      hello = await this.run(this.start(), '{"op":"hello"}\n')
    }
    if (hello.code !== 0) throw this.failure(hello.stderr, hello.code)
    const said = this.read(hello.stdout, isHello, 'hello')
    if (!said.ok) throw new Error(`${this.host}: python3 is ${said.python.join('.')}, moka needs 3.11 or later`)
    this.hello = said
  }

  private openMaster(): void {
    if (this.master) return
    if (!this.control) {
      // Unique and private, made only once the environment is settled: a shared host cannot pre-create it.
      const base = this.env['XDG_RUNTIME_DIR'] || tmpdir()
      this.control = mkdtempSync(join(base, 'mokaccino-ssh-'))
      this.controlPath = join(this.control, createHash('sha256').update(this.host).digest('hex').slice(0, 16))
    }
    const master = this.remote('', 'master')
    master.stdin.end()
    master.stdout.resume()
    master.stderr.resume()
    master.on('error', () => {})
    master.once('close', () => {
      if (this.master === master) this.master = undefined
    })
    this.master = master
  }

  /** Copies the bundle to `~/.mokaccino-server/<version>/` (unpacked aside, then renamed). */
  private async install(): Promise<void> {
    const version = this.version!
    const part = `${version}.part`
    const child = this.remote(
      `mkdir -p ~/.mokaccino-server && cd ~/.mokaccino-server && rm -rf ${part} && mkdir ${part} && ` +
        `tar -x -f - -C ${part} && rm -rf ${version} && mv ${part} ${version}`,
    )
    const tar = spawn('tar', ['-c', '-f', '-', '-C', this.bundle, '--exclude=__pycache__', ...SKIPPED.map((one) => `--exclude=./${one}`), '.'], {
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    tar.stdout.pipe(child.stdin)
    // The host gave up: tar would wait forever on a pipe nobody reads.
    child.once('close', () => tar.kill())
    const [result] = await Promise.all([this.run(child), this.run(tar, undefined, true)])
    if (result.code !== 0) throw this.failure(result.stderr, result.code, 'could not install moka')
  }

  /**
   * Sends moka's config as it is here: the files mokaccino owns, a key
   * written in a file swapped for a variable. The values of the variables
   * the config names are kept, to go with each moka (never written there).
   */
  private async sendConfig(): Promise<void> {
    const folder = this.env['MOKA_CONFIG_DIR']
    const files: Record<string, string> = {}
    if (folder) {
      for (const name of SENT) Object.assign(files, await textFiles(folder, name))
    }
    // The setup role, as it reads on this host: its folder, and where images are built.
    const there = this.configFolder()
    if (there) files[`roles/${SETUP_ROLE}.toml`] = setupRoleToml(there, this.host)
    const keys: Record<string, string> = {}
    if (files['servers.toml']) files['servers.toml'] = withoutKeys(files['servers.toml'], keys)
    if (files['mcp.toml']) files['mcp.toml'] = withoutMcpSecrets(files['mcp.toml'], keys)
    const referenced = new Set<string>()
    for (const name of NAMING) {
      if (!files[name]) continue
      try {
        findReferences(parse(files[name]), referenced)
      } catch {
        // The file still cannot be parsed: nothing safe to forward from it.
      }
    }
    for (const variable of referenced) {
      const value = this.env[variable]
      if (value !== undefined && !machine(variable) && keys[variable] === undefined) keys[variable] = value
    }
    const sent = await this.run(this.start(), JSON.stringify({ op: 'config', files }) + '\n')
    if (sent.code !== 0) throw this.failure(sent.stderr, sent.code, 'could not send the config')
    this.keys = keys
  }

  /**
   * Writes `input` to a child, then gathers its output until it exits; not
   * its stdout when that is piped on (`tar`'s bytes, kept as bytes).
   */
  private run(child: ChildProcess, input?: string, piped = false): Promise<{ code: number | null; stdout: string; stderr: string }> {
    let stdout = ''
    let stderr = ''
    if (!piped) child.stdout?.setEncoding('utf8').on('data', (text: string) => (stdout += text))
    child.stderr?.setEncoding('utf8').on('data', (text: string) => (stderr += text))
    child.stdin?.on('error', () => {})
    if (input !== undefined) child.stdin?.end(input)
    return new Promise((resolve) => {
      child.once('error', (error) => resolve({ code: -1, stdout, stderr: error.message }))
      child.once('close', (code) => resolve({ code, stdout, stderr }))
    })
  }

  /** The helper's answer, read: one not of the shape asked (a traceback, another version's) says so. */
  private read<T>(text: string, is: (value: unknown) => value is T, op: string): T {
    let value: unknown
    try {
      value = JSON.parse(text)
    } catch {
      value = undefined
    }
    if (!is(value)) throw new Error(`${this.host}: ${op}: an answer mokaccino cannot read`)
    return value
  }

  private failure(stderr: string, code: number | null, what?: string): Error {
    const last = lastLine(stderr)
    return new Error(`${this.host}: ${what ? `${what}: ` : ''}${last || `exited (${code})`}`)
  }
}

/** The bundle's version: a hash of what is sent, so a changed bundle is installed anew. */
async function bundleVersion(bundle: string): Promise<string> {
  const hash = createHash('sha256')
  const walk = async (folder: string, relative: string): Promise<void> => {
    const entries = (await readdir(join(folder, relative), { withFileTypes: true })).sort((a, b) =>
      a.name < b.name ? -1 : 1,
    )
    for (const entry of entries) {
      const path = relative ? `${relative}/${entry.name}` : entry.name
      if (entry.name === '__pycache__' || SKIPPED.includes(path)) continue
      if (entry.isDirectory()) await walk(folder, path)
      else if (entry.isFile()) hash.update(`${path}\0`).update(await readFile(join(folder, path))).update('\0')
    }
  }
  await walk(bundle, '')
  return hash.digest('hex').slice(0, 16)
}

/** The text files at `name` in `folder` (one file, or a folder's, at any depth), by relative path. */
async function textFiles(folder: string, name: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {}
  const path = join(folder, name)
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOTDIR') files[name] = await readFile(path, 'utf8')
    else if (code !== 'ENOENT') throw error
    return files
  }
  for (const entry of entries) {
    if (entry.name.endsWith('.tmp')) continue
    if (entry.isDirectory() || entry.isFile()) Object.assign(files, await textFiles(folder, `${name}/${entry.name}`))
  }
  return files
}

/** What is sent when a config file cannot be parsed: no raw text, so no plaintext secret leaves this machine. */
const UNSENT = '# not sent: this file could not be read\n'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Keeps `value` under a unique variable name in `keys`; returns the variable. */
function keepKey(keys: Record<string, string>, base: string, value: string): string {
  let variable = base
  while (keys[variable] !== undefined) variable += '_'
  keys[variable] = value
  return variable
}

/** `servers.toml` with each literal key swapped for a variable, whose value goes in `keys`. */
function withoutKeys(text: string, keys: Record<string, string>): string {
  let data: Record<string, unknown>
  try {
    data = parse(text) as Record<string, unknown>
  } catch {
    return UNSENT
  }
  const servers = data['servers']
  if (servers === undefined) return text
  if (!isRecord(servers)) return UNSENT
  let swapped = false
  for (const [name, server] of Object.entries(servers)) {
    if (!isRecord(server)) continue
    const key = server['api_key']
    if (typeof key !== 'string' || !key || key.startsWith('$')) continue
    const variable = keepKey(keys, `MOKACCINO_KEY_${name.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`, key)
    server['api_key'] = `$${variable}`
    swapped = true
  }
  return swapped ? stringify(data) : text
}

/** `mcp.toml` with literal `env` and `headers` values swapped for variables, whose values go in `keys`. */
function withoutMcpSecrets(text: string, keys: Record<string, string>): string {
  let data: Record<string, unknown>
  try {
    data = parse(text) as Record<string, unknown>
  } catch {
    return UNSENT
  }
  const servers = data['servers']
  if (servers === undefined) return text
  if (!isRecord(servers)) return UNSENT
  let swapped = false
  for (const [name, server] of Object.entries(servers)) {
    if (!isRecord(server)) continue
    for (const section of ['env', 'headers'] as const) {
      const values = server[section]
      if (!isRecord(values)) continue
      for (const [key, value] of Object.entries(values)) {
        if (typeof value !== 'string' || !value || REFERENCE_ONE.test(value)) continue
        const variable = keepKey(
          keys,
          `MOKACCINO_MCP_${name}_${section}_${key}`.toUpperCase().replace(/[^A-Z0-9]/g, '_'),
          value,
        )
        values[key] = `$${variable}`
        swapped = true
      }
    }
  }
  return swapped ? stringify(data) : text
}

/** `$VAR` and `${VAR}` references in parsed TOML strings, never in comments. */
function findReferences(value: unknown, found: Set<string>): void {
  if (typeof value === 'string') {
    for (const match of value.matchAll(REFERENCE)) found.add(match[1] ?? match[2]!)
  } else if (Array.isArray(value)) {
    for (const one of value) findReferences(one, found)
  } else if (isRecord(value)) {
    for (const one of Object.values(value)) findReferences(one, found)
  }
}

function machine(variable: string): boolean {
  return MACHINE.has(variable) || MACHINE_PREFIXES.some((prefix) => variable.startsWith(prefix))
}

/**
 * The hosts the user's ssh config names (`Host` lines, without patterns),
 * following `Include` (plain paths and `folder/*`): suggestions for adding
 * a remote project. Read, never written.
 */
export async function sshHosts(home: string): Promise<string[]> {
  const ssh = join(home, '.ssh')
  const hosts = new Set<string>()
  const seen = new Set<string>()
  const read = async (file: string): Promise<void> => {
    if (seen.has(file) || seen.size > 50) return
    seen.add(file)
    const text = await readFile(file, 'utf8').catch(() => '')
    for (const line of text.split('\n')) {
      const [keyword, ...values] = line.trim().split(/\s+/)
      const key = keyword?.toLowerCase()
      if (key === 'host') {
        for (const value of values) if (!/[*?!]/.test(value) && value !== 'local') hosts.add(value)
      } else if (key === 'include') {
        for (const value of values) {
          const path = value.startsWith('~/') ? join(home, value.slice(2)) : value.startsWith('/') ? value : join(ssh, value)
          if (path.endsWith('/*')) {
            const folder = path.slice(0, -2)
            for (const name of (await readdir(folder).catch(() => [] as string[])).sort()) await read(join(folder, name))
          } else if (!/[*?]/.test(path)) await read(path)
        }
      }
    }
  }
  await read(join(ssh, 'config'))
  return [...hosts].filter((host) => {
    try {
      checkHost(host)
      return true
    } catch {
      return false
    }
  })
}

// The shapes of the helper's answers (remote-start.py), checked lightly: what feeds the window.
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every((one) => typeof one === 'string')
const isTextsByName = (value: unknown): value is Record<string, string> => isObject(value) && Object.values(value).every((one) => typeof one === 'string')
const isFound = (value: unknown): value is Record<string, boolean> => isObject(value) && Object.values(value).every((one) => typeof one === 'boolean')
const isEntries = (value: unknown): value is DirEntry[] =>
  Array.isArray(value) && value.every((one) => isObject(one) && typeof one['name'] === 'string' && typeof one['dir'] === 'boolean')
const isBytesHead = (value: unknown): value is { size: number; follows?: boolean } => isObject(value) && typeof value['size'] === 'number'
const isMade = (value: unknown): value is { path: string } => isObject(value) && typeof value['path'] === 'string'
const isGitOut = (value: unknown): value is { out: string | null } => isObject(value) && (typeof value['out'] === 'string' || value['out'] === null)
const isFolders = (value: unknown): value is { path: string; folders: string[] } => isObject(value) && typeof value['path'] === 'string' && isTexts(value['folders'])
const isHello = (value: unknown): value is Hello =>
  isObject(value) && typeof value['home'] === 'string' && Array.isArray(value['python']) && typeof value['ok'] === 'boolean' && (value['env'] === null || isTextsByName(value['env']))
