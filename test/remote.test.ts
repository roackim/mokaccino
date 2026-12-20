/**
 * moka on a remote host, through a fake ssh (`test/fake-ssh`): a command runs
 * in a home folder of its own with a bare environment, as on another machine.
 * Needs mokaccino's own moka (`npm run moka`): that is what gets installed.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Core } from '../src/core/core'
import { Moka } from '../src/core/moka'
import { checkHost, RemoteMoka } from '../src/core/remote'
import { Session } from '../src/core/session'
import { Terminals } from '../src/core/terminals'
import { SETUP_ROLE, writeSetupRole } from '../src/core/setup-role'
import { MODEL } from './fake-model'
import { mokaEnv, next, tokens, type MokaEnv } from './moka-env'

const BUNDLE = join(process.cwd(), 'build', 'moka')
const SSH = [join(process.cwd(), 'test', 'fake-ssh')]
const KEY = 'sk-secret-from-this-machine'

let env: MokaEnv
let home: string
let remotes: RemoteMoka[]

beforeEach(async () => {
  env = await mokaEnv()
  home = join(env.root, 'host-home')
  mkdirSync(home)
  remotes = []
})

afterEach(async () => {
  for (const remote of remotes) remote.close()
  await env.dispose()
})

/** A remote moka on the fake host; `local`: variables of this machine. */
function remote(local: Record<string, string> = {}, host = 'buddy'): RemoteMoka {
  const moka = new RemoteMoka({
    host,
    bundle: BUNDLE,
    ssh: SSH,
    env: { ...env.moka.env, FAKE_SSH_HOME: home, ...local },
  })
  remotes.push(moka)
  return moka
}

/** Every file under `folder`, with its text. */
function everything(folder: string): string {
  let all = ''
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) all += readFileSync(join(entry.parentPath, entry.name), 'utf8')
  }
  return all
}

/** A fake ssh that records a `moka` or `terminal` request line, delegating every other call. */
function captureSsh(file: string): string {
  const wrapper = join(home, 'capture-ssh')
  const quote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`
  writeFileSync(
    wrapper,
    `#!/bin/sh
case "$*" in
  *"/start"*)
    IFS= read -r first || true
    case "$first" in
      *'"op":"moka"'*|*'"op":"terminal"'*)
        printf '%s\\n' "$first" > ${quote(file)}
        cat >/dev/null
        exit 0
        ;;
      *) { printf '%s\\n' "$first"; cat; } | exec ${quote(SSH[0]!)} "$@" ;;
    esac
    ;;
  *) exec ${quote(SSH[0]!)} "$@" ;;
esac
`,
    { mode: 0o755 },
  )
  return wrapper
}

// Pure: run with or without the bundle.
describe('a host name', () => {
  it('takes a host name, never an option', () => {
    expect(checkHost('gpu1')).toBe('gpu1')
    expect(checkHost('me@box.example.org')).toBe('me@box.example.org')
    for (const bad of ['-oProxyCommand=x', '', 'a b', 'local', 'a;b', 7]) expect(() => checkHost(bad)).toThrow('bad host')
  })
})

describe.skipIf(!existsSync(join(BUNDLE, 'start')))('a remote host', () => {
  it('gets moka installed once, in a folder per bundle', async () => {
    const moka = remote()
    await moka.ready()
    expect(moka.home).toBe(home)
    const versions = readdirSync(join(home, '.mokaccino-server')).filter((name) => name !== 'config')
    expect(versions).toHaveLength(1)
    const installed = join(home, '.mokaccino-server', versions[0]!)
    expect(existsSync(join(installed, 'start'))).toBe(true)
    expect(existsSync(join(installed, 'lib', 'moka_code'))).toBe(true)
    expect(existsSync(join(installed, 'requirements.txt'))).toBe(false)

    const before = statSync(installed).mtimeMs
    await remote().ready()
    expect(statSync(installed).mtimeMs).toBe(before)
  })

  it('gets the config, its keys never written there; moka runs with them', async () => {
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    const servers = readFileSync(join(config, 'servers.toml'), 'utf8')
    writeFileSync(join(config, 'servers.toml'), servers.replace('[servers.fake]\n', '[servers.fake]\napi_key = "$FAKE_KEY"\n'))
    // moka's own state on the host stays.
    mkdirSync(join(home, '.mokaccino-server', 'config'), { recursive: true })
    writeFileSync(join(home, '.mokaccino-server', 'config', 'state.toml'), '# the host\'s\n')

    const moka = remote({ FAKE_KEY: KEY, HOME: '/not/the/host' })
    env.model.script([{ text: 'from afar' }])
    const session = new Session({
      moka,
      cwd: env.project,
      settings: { server: 'fake', model: MODEL, role: 'chat', sandbox: null },
    })
    try {
      await session.start()
      await session.prompt('hi')
      await next(session, 'TurnEnded')
      expect(tokens(session)).toBe('from afar')
    } finally {
      await session.close()
    }
    expect(env.model.authorizations).toEqual([`Bearer ${KEY}`])

    const sent = join(home, '.mokaccino-server', 'config')
    expect(readFileSync(join(sent, 'servers.toml'), 'utf8')).toContain('api_key = "$FAKE_KEY"')
    expect(existsSync(join(sent, 'roles', 'chat.toml'))).toBe(true)
    expect(readFileSync(join(sent, 'state.toml'), 'utf8')).toBe('# the host\'s\n')
    expect(everything(home)).not.toContain(KEY)
  })

  it('gets a key written in the config as a variable', async () => {
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    const servers = readFileSync(join(config, 'servers.toml'), 'utf8')
    writeFileSync(join(config, 'servers.toml'), servers.replace('[servers.fake]\n', `[servers.fake]\napi_key = "${KEY}"\n`))

    const moka = remote()
    env.model.script([{ text: 'ok' }])
    const session = new Session({ moka, cwd: env.project, settings: { server: 'fake', model: MODEL, role: 'chat', sandbox: null } })
    try {
      await session.start()
      await session.prompt('hi')
      await next(session, 'TurnEnded')
    } finally {
      await session.close()
    }
    expect(env.model.authorizations).toEqual([`Bearer ${KEY}`])
    expect(readFileSync(join(home, '.mokaccino-server', 'config', 'servers.toml'), 'utf8')).toContain(
      'api_key = "$MOKACCINO_KEY_FAKE"',
    )
    expect(everything(home)).not.toContain(KEY)
  })

  it('never writes a literal key when servers.toml cannot be parsed', async () => {
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    writeFileSync(join(config, 'servers.toml'), `[servers.fake\napi_key = "${KEY}"\n`)
    await remote().ready()
    expect(everything(home)).not.toContain(KEY)
    expect(readFileSync(join(home, '.mokaccino-server', 'config', 'servers.toml'), 'utf8')).not.toContain('api_key')
  })

  it('scrubs MCP secrets and ignores references in comments', async () => {
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    const servers = readFileSync(join(config, 'servers.toml'), 'utf8')
    writeFileSync(join(config, 'servers.toml'), `# api_key = "$SECRET_VAR"\n${servers}`)
    writeFileSync(
      join(config, 'mcp.toml'),
      '[servers.mine]\ntype = "http"\nurl = "https://example.test"\n\n' +
        '[servers.mine.headers]\nAuthorization = "Bearer mcp-secret"\n\n' +
        '[servers.mine.env]\nTOKEN = "env-secret"\n',
    )
    const captured = join(home, 'moka-request.json')
    const moka = new RemoteMoka({
      host: 'buddy',
      bundle: BUNDLE,
      ssh: [captureSsh(captured)],
      env: { ...env.moka.env, FAKE_SSH_HOME: home, SECRET_VAR: 'do-not-forward' },
    })
    remotes.push(moka)
    await moka.ready()
    expect(everything(home)).not.toContain('mcp-secret')
    expect(everything(home)).not.toContain('env-secret')
    const mcp = readFileSync(join(home, '.mokaccino-server', 'config', 'mcp.toml'), 'utf8')
    expect(mcp).toContain('$MOKACCINO_MCP_')
    expect(mcp).not.toContain('Bearer mcp-secret')
    const child = moka.spawn([], env.project)
    await vi.waitFor(() => expect(existsSync(captured)).toBe(true))
    const request = JSON.parse(readFileSync(captured, 'utf8')) as { env?: Record<string, string> }
    expect(request.env?.['SECRET_VAR']).toBeUndefined()
    expect(JSON.stringify(request)).not.toContain('do-not-forward')
    child.kill()
  })

  it('keeps templated MCP headers and forwards their variables', async () => {
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    writeFileSync(
      join(config, 'mcp.toml'),
      '[servers.mine]\ntype = "http"\nurl = "https://example.test"\n\n' +
        '[servers.mine.headers]\nAuthorization = "Bearer $TOKEN"\n',
    )
    const captured = join(home, 'templated-mcp.json')
    const moka = new RemoteMoka({
      host: 'buddy',
      bundle: BUNDLE,
      ssh: [captureSsh(captured)],
      env: { ...env.moka.env, FAKE_SSH_HOME: home, TOKEN: 'token-value' },
    })
    remotes.push(moka)
    await moka.ready()
    const mcp = readFileSync(join(home, '.mokaccino-server', 'config', 'mcp.toml'), 'utf8')
    expect(mcp).toContain('Bearer $TOKEN')
    expect(mcp).not.toContain('$MOKACCINO_MCP_')
    expect(everything(home)).not.toContain('token-value')
    const child = moka.spawn([], env.project)
    await vi.waitFor(() => expect(existsSync(captured)).toBe(true))
    const request = JSON.parse(readFileSync(captured, 'utf8')) as { env?: Record<string, string> }
    expect(request.env?.['TOKEN']).toBe('token-value')
    child.kill()
  })

  it('does not send API keys to a sandbox terminal', async () => {
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    const servers = readFileSync(join(config, 'servers.toml'), 'utf8')
    writeFileSync(join(config, 'servers.toml'), servers.replace('[servers.fake]\n', '[servers.fake]\napi_key = "$FAKE_KEY"\n'))
    const captured = join(home, 'terminal-request.json')
    const moka = new RemoteMoka({
      host: 'buddy',
      bundle: BUNDLE,
      ssh: [captureSsh(captured)],
      env: { ...env.moka.env, FAKE_SSH_HOME: home, FAKE_KEY: KEY },
    })
    remotes.push(moka)
    await moka.ready()
    const child = await moka.terminal(env.project, 90, 20, 'box')
    await vi.waitFor(() => expect(existsSync(captured)).toBe(true))
    const request = JSON.parse(readFileSync(captured, 'utf8')) as { env?: Record<string, string> }
    expect(request.env?.['FAKE_KEY']).toBeUndefined()
    expect(JSON.stringify(request)).not.toContain(KEY)
    child.kill()
  })

  it("gives moka the host's login environment, the keys over it", async () => {
    // A startup file that adds a tool to PATH, exports a variable and prints a banner.
    mkdirSync(join(home, 'tools'))
    writeFileSync(join(home, 'tools', 'hostonly'), '#!/bin/sh\necho "tool ran"\n', { mode: 0o755 })
    writeFileSync(
      join(home, '.profile'),
      'echo "Welcome to buddy"\nexport PATH="$HOME/tools:$PATH"\nexport FROM_PROFILE=yes\nexport FAKE_KEY=host-own\n',
    )
    const config = env.moka.env['MOKA_CONFIG_DIR']!
    const servers = readFileSync(join(config, 'servers.toml'), 'utf8')
    writeFileSync(join(config, 'servers.toml'), servers.replace('[servers.fake]\n', '[servers.fake]\napi_key = "$FAKE_KEY"\n'))

    const moka = remote({ FAKE_SSH_SHELL: '/bin/sh', FAKE_KEY: KEY })
    env.model.script(
      [{ tool: 'bash', args: { command: 'hostonly; echo "profile=$FROM_PROFILE"' }, id: 'c1' }],
      [{ text: 'ok' }],
    )
    const session = new Session({ moka, cwd: env.project, settings: { server: 'fake', model: MODEL, role: 'asker', sandbox: null } })
    try {
      await session.start()
      await session.prompt('go')
      await next(session, 'PermissionRequest')
      await session.approve('c1')
      await next(session, 'TurnEnded')
    } finally {
      await session.close()
    }
    const result = JSON.stringify(env.model.requests.at(-1)?.messages)
    expect(result).toContain('tool ran')
    expect(result).toContain('profile=yes')
    expect(result).not.toContain('Welcome to buddy')
    // This machine's key wins over the host's own.
    expect(env.model.authorizations[0]).toBe(`Bearer ${KEY}`)
  })

  it('reads the login shell once a connection, not once a git call', async () => {
    // A startup file that counts its runs, and puts git's PATH there.
    writeFileSync(join(home, '.profile'), 'echo run >> "$HOME/logins"\n')
    const project = join(home, 'repo')
    mkdirSync(project)
    execFileSync('git', ['init', '-q', project])
    writeFileSync(join(project, 'a.txt'), 'a\n')
    const moka = remote({ FAKE_SSH_SHELL: '/bin/sh' })
    await moka.ready()
    const logins = () => readFileSync(join(home, 'logins'), 'utf8').split('\n').filter(Boolean).length
    const before = logins()
    for (let n = 0; n < 3; n++) expect(await moka.projectGit(project, ['status', '--porcelain=v2', '-z'])).toContain('a.txt')
    expect(await moka.projectFiles(project)).toContain('a.txt')
    expect(logins()).toBe(before)
  })

  it('lists moka\'s choices there', async () => {
    const { items, error } = await remote().list(['models'], env.project)
    expect(error).toBeUndefined()
    expect(items).toContainEqual(expect.objectContaining({ server: 'fake', name: MODEL }))
  })

  it('reads, writes and removes files, and lists folders', async () => {
    const moka = remote()
    expect(await moka.readFile('sessions/one/session.json')).toBeUndefined()
    await moka.writeFile('sessions/one/session.json', '{"title": "été"}\n')
    expect(await moka.readFile('sessions/one/session.json')).toBe('{"title": "été"}\n')
    expect(await moka.readFile(join(home, '.mokaccino-server', 'sessions', 'one', 'session.json'))).toBe(
      '{"title": "été"}\n',
    )
    await moka.removeFile('sessions/one')
    expect(existsSync(join(home, '.mokaccino-server', 'sessions', 'one'))).toBe(false)

    mkdirSync(join(home, 'code', 'b'), { recursive: true })
    mkdirSync(join(home, 'code', 'a'))
    writeFileSync(join(home, 'code', 'file'), '')
    expect(await moka.folders('~/code')).toEqual({ path: join(home, 'code'), folders: ['a', 'b'] })
    await expect(moka.folders('~/nowhere')).rejects.toThrow('cannot list')
  })

  it('says why it cannot be reached', async () => {
    await expect(remote({}, 'unreachable').ready()).rejects.toThrow('unreachable: ')
  })
})

describe.skipIf(!existsSync(join(BUNDLE, 'start')))('a remote project', () => {
  const settings = { server: 'fake', model: MODEL, role: 'chat', sandbox: null }
  let cores: Core[]

  beforeEach(() => {
    cores = []
  })

  afterEach(async () => {
    await Promise.all(cores.map((core) => core.close()))
  })

  /** A core whose remote hosts go through the fake ssh (a new one = the app reopened). */
  async function open(browsedKept?: number): Promise<Core> {
    const local = new Moka({ command: env.moka.command as string[], env: { ...env.moka.env, FAKE_SSH_HOME: home } })
    const core = new Core({
      moka: local,
      stateDir: join(env.root, 'mokaccino'),
      prepareSetup: () => writeSetupRole(env.moka.env['MOKA_CONFIG_DIR']!),
      remote: (host) => new RemoteMoka({ host, bundle: BUNDLE, ssh: SSH, base: local }),
      browsedKept,
    })
    cores.push(core)
    await core.load()
    return core
  }

  it('keeps its sessions on the host, and finds them again', async () => {
    env.model.script([{ text: 'hello from buddy' }])
    const core = await open()
    const project = await core.addProject(env.project, 'buddy')
    expect(project).toEqual({ host: 'buddy', path: env.project })
    expect(core.hosts()).toEqual({ buddy: { state: 'ready' } })

    const { id } = await core.create(project, settings)
    const ended = new Promise<void>((resolve) =>
      core.on('event', (from, { event }) => from === id && event.type === 'TurnEnded' && resolve()),
    )
    await core.prompt(id, 'hi')
    await ended
    expect(core.conversation(id)).toBe(`~/.mokaccino-server/sessions/${id}/conversation.json`)
    const kept = join(home, '.mokaccino-server', 'sessions', id)
    expect(JSON.parse(readFileSync(join(kept, 'session.json'), 'utf8'))).toMatchObject({ number: 1, project })
    await core.close()
    expect(existsSync(join(kept, 'conversation.json'))).toBe(true)
    expect(existsSync(join(env.root, 'mokaccino', 'sessions', id))).toBe(false)

    const again = await open()
    expect(again.projects()).toEqual([project])
    await again.reach('buddy')
    expect(again.list()).toEqual([expect.objectContaining({ id, title: 'Chat #1', project })])
    const events = await again.since(id, 0)
    expect(events.map(({ event }) => event.type)).toContain('User')

    await again.delete(id)
    expect(existsSync(kept)).toBe(false)
  })

  it('sets a sandbox up on the host, and brings its files back to this machine', async () => {
    const core = await open()
    const project = await core.addProject(env.project, 'buddy')
    const from = await core.create(project, settings)
    const setup = await core.createSetup(from.id)
    expect(setup.settings.role).toBe(SETUP_ROLE)
    const there = join(home, '.mokaccino-server', 'config', 'sandboxes')
    env.model.script(
      [{ tool: 'write', args: { path: join(there, 'box.toml'), content: 'type = "bubblewrap"\ndescription = "On buddy"\n' }, id: 'w1' }],
      [{ text: 'Ready.' }],
    )
    core.on('session', (info) => info.id === setup.id && info.status === 'approval' && void core.approve(info.id, 'w1').catch(() => {}))
    await core.prompt(setup.id, 'a bubblewrap box')
    await vi.waitFor(
      () =>
        expect(core.list().find((one) => one.id === setup.id)?.setup?.changes).toEqual([
          { name: 'box', type: 'bubblewrap', description: 'On buddy', built: null, host: 'buddy', problems: [] },
        ]),
      { timeout: 15000 },
    )
    // The role there names the host's folder and the host.
    const system = JSON.stringify(env.model.requests.find((request) => JSON.stringify(request).includes('setting up sandboxes'))?.messages[0])
    expect(system).toContain(join(home, '.mokaccino-server', 'config'))
    expect(system).toContain('buddy')
    // Here, in the config every host gets.
    const here = join(env.moka.env['MOKA_CONFIG_DIR']!, 'sandboxes', 'box.toml')
    expect(readFileSync(here, 'utf8')).toContain('On buddy')

    // The machine's view: its backends, and the sandbox listed there.
    const machine = await core.sandboxMachine('buddy')
    expect(machine.images).toMatchObject({ box: null })
    expect(Object.keys(machine.backends).sort()).toEqual(['bubblewrap', 'docker', 'podman'])
    expect(machine.folder).toBe(join(home, '.mokaccino-server', 'config'))
  })

  it('opens a terminal on the host, in the project, through the bundle', async () => {
    const moka = remote({ FAKE_SSH_SHELL: '/bin/sh' })
    mkdirSync(join(home, 'app'))
    const terminals = new Terminals()
    let shown = ''
    terminals.on('data', (_, data) => (shown += Buffer.from(data).toString()))
    const id = await terminals.open(moka, { host: 'buddy', path: '~/app' }, 90, 20)
    terminals.write(id, 'echo "at $(pwd) $(stty size)"\r')
    await vi.waitFor(() => expect(shown).toContain(`at ${join(home, 'app')} 20 90`), { timeout: 10000 })
    terminals.close(id)
  })

  it("opens a terminal in a sandbox of the host: moka's shell there, with its config", async () => {
    const moka = remote()
    mkdirSync(join(home, 'app'))
    const terminals = new Terminals()
    let shown = ''
    terminals.on('data', (_, data) => (shown += Buffer.from(data).toString()))
    let ended: number | null | undefined
    terminals.on('exit', (_, code) => (ended = code))
    await terminals.open(moka, { host: 'buddy', path: '~/app' }, 90, 20, 'nope')
    await vi.waitFor(() => expect(ended).toBe(2), { timeout: 15000 })
    expect(shown).toContain('unknown sandbox "nope"')
  })

  it('lists the folders of the host', async () => {
    mkdirSync(join(home, 'work'))
    const core = await open()
    expect(await core.folders('buddy')).toEqual({ path: home, folders: ['.mokaccino-server', 'work'] })
    await expect(core.folders('buddy', 'relative')).rejects.toThrow('absolute')
  })

  it('lets go of a host only browsed, keeps one with a project', async () => {
    mkdirSync(join(home, 'work'))
    const core = await open(300)
    await core.folders('buddy')
    expect(Object.keys(core.hosts())).toEqual(['buddy'])
    await vi.waitFor(() => expect(core.hosts()).toEqual({}), { timeout: 3000 })
    // Browsed, then a project added there: kept past the time.
    await core.folders('buddy')
    await core.addProject(join(home, 'work'), 'buddy')
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(core.hosts()['buddy']).toMatchObject({ state: 'ready' })
  })

  it('stays in the sidebar when its host cannot be reached, and says why', async () => {
    const core = await open()
    await expect(core.addProject('/srv/app', 'unreachable')).rejects.toThrow('Connection refused')
    expect(core.projects()).toEqual([{ host: 'unreachable', path: '/srv/app' }])
    expect(core.hosts()['unreachable']).toMatchObject({ state: 'unreachable', error: expect.stringContaining('refused') })
    await expect(core.create({ host: 'unreachable', path: '/srv/app' }, settings)).rejects.toThrow('refused')
  })
})
