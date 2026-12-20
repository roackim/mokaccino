import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { tempFolder } from './temp'
import { MOKA_COMMAND } from './moka-env'
import { SETUP_ROLE, writeSetupRole } from '../src/core/setup-role'
import {
  watchConfig,
  checkContext,
  checkMcp,
  checkRoles,
  checkServers,
  contextToml,
  ensureMokaProject,
  mcpToml,
  mokaProjectKey,
  readContext,
  readMcp,
  readRoles,
  readServers,
  roleToml,
  serversToml,
  writeConfigFile,
  writeRoles,
} from '../src/core/moka-files'
import { Moka } from '../src/core/moka'

const temp = () => tempFolder('files')

describe('servers.toml', () => {
  it('is read into the form, keeping what the form does not show', async () => {
    const folder = temp()
    expect(await readServers(folder)).toEqual({ servers: [] })
    writeFileSync(
      join(folder, 'servers.toml'),
      `# mine
[servers.deepseek]
api_key = "$DEEPSEEK_API_KEY"
timeout = 60.0

[servers.local]
type = "llamacpp"
base_url = "http://box.local:8080/v1"

[servers.router]
type = "openrouter"
models = ["a/b", "c/d"]
providers = ["p"]

[servers.router.providers_by_model]
"a/b" = ["q"]
`,
    )
    const { servers } = await readServers(folder)
    expect(servers).toEqual([
      { name: 'deepseek', type: 'deepseek', api_key: '$DEEPSEEK_API_KEY', rest: { timeout: 60 } },
      { name: 'local', type: 'llamacpp', base_url: 'http://box.local:8080/v1', rest: {} },
      { name: 'router', type: 'openrouter', models: ['a/b', 'c/d'], providers: ['p'], rest: { providers_by_model: { 'a/b': ['q'] } } },
    ])
    // Written back, then read again: the same servers.
    writeFileSync(join(folder, 'servers.toml'), serversToml(servers))
    expect((await readServers(folder)).servers).toEqual(servers)
    expect(readFileSync(join(folder, 'servers.toml'), 'utf8')).toContain('type = "deepseek"')
  })

  it('says when it is not TOML', async () => {
    const folder = temp()
    writeFileSync(join(folder, 'servers.toml'), '[servers.x\n')
    expect((await readServers(folder)).error).toMatch(/^servers\.toml: /)
  })

  it('reports read errors other than a missing file', async () => {
    const folder = temp()
    mkdirSync(join(folder, 'servers.toml'))
    expect((await readServers(folder)).error).toMatch(/^servers\.toml: /)
  })

  it('is checked as the window sends it', () => {
    expect(checkServers([{ name: ' a ', type: 'deepseek', base_url: 'http://ignored', api_key: '$K', rest: {} }])).toEqual([
      { name: 'a', type: 'deepseek', api_key: '$K', rest: {} },
    ])
    expect(() => checkServers([{ name: 'a b', type: 'deepseek' }])).toThrow(/name/)
    expect(() => checkServers([{ name: 'a', type: 'deepseek' }, { name: 'a', type: 'llamacpp' }])).toThrow(/two servers/)
    expect(() => checkServers([{ name: 'a', type: 'gpt' }])).toThrow(/unknown type/)
    expect(() => checkServers([{ name: 'a', type: 'openai-compatible' }])).toThrow(/address/)
    expect(() => checkServers([{ name: 'a', type: 'llamacpp', base_url: 'box:8080' }])).toThrow(/http/)
    expect(checkServers([{ name: 'r', type: 'openrouter', models: [' x ', ''], providers: [] }])).toEqual([
      { name: 'r', type: 'openrouter', models: ['x'], rest: {} },
    ])
  })

  it('is replaced atomically, the previous one kept as .bak', async () => {
    const folder = temp()
    await writeConfigFile(folder, 'servers.toml', 'one\n')
    await writeConfigFile(folder, 'servers.toml', 'two\n')
    expect(readFileSync(join(folder, 'servers.toml'), 'utf8')).toBe('two\n')
    expect(readFileSync(join(folder, 'servers.toml.bak'), 'utf8')).toBe('one\n')
  })

  it.skipIf(!MOKA_COMMAND)('as written, is what moka reads', async () => {
    const folder = temp()
    const servers = checkServers([
      { name: 'deepseek', type: 'deepseek', api_key: '$HOME', rest: {} },
      { name: 'local', type: 'llamacpp', base_url: 'http://127.0.0.1:9/v1', rest: {} },
      { name: 'router', type: 'openrouter', api_key: '$HOME', models: ['a/b'], providers: ['p'], rest: {} },
      { name: 'any', type: 'openai-compatible', base_url: 'https://example.invalid/v1', rest: {} },
    ])
    await writeConfigFile(folder, 'servers.toml', serversToml(servers))
    const moka = new Moka({ command: MOKA_COMMAND, env: { ...process.env, MOKA_CONFIG_DIR: folder } })
    expect(await moka.check(temp())).toMatchObject({ ok: true, problems: [] })
  })
})

describe('roles', () => {
  const role = (name: string, change: object = {}) => ({
    name,
    description: 'Asks first',
    prompt: 'You help.',
    color: '',
    require_sandbox: false,
    preserve_thinking: true,
    tool_timeout: 300,
    instruction_files: ['AGENTS.md'],
    tools: { read: 'yes', write: 'ask', edit: 'ask', bash: 'ask', ask: 'yes' },
    mcps: {},
    bash_ask: ['git push'],
    bash_deny: [],
    rest: {},
    ...change,
  })

  it('are read from their files, written back the same, and removed aside', async () => {
    const folder = temp()
    const roles = checkRoles([role('careful'), role('loose', { tool_timeout: 600, instruction_files: [], color: '#ff8800', require_sandbox: true })])
    await writeRoles(folder, roles)
    expect((await readRoles(folder)).roles).toEqual(roles)
    await writeRoles(folder, roles.slice(0, 1))
    expect((await readRoles(folder)).roles.map((r) => r.name)).toEqual(['careful'])
    expect(readFileSync(join(folder, 'roles', 'loose.toml.removed'), 'utf8')).toContain('instruction_files = []')
  })

  it('keep what the form does not show, and say which file is not TOML', async () => {
    const folder = temp()
    mkdirSync(join(folder, 'roles'))
    writeFileSync(join(folder, 'roles', 'old.toml'), 'description = "x"\nprompt = "p"\nfuture = 1\n[tools]\nread = "yes"\n')
    writeFileSync(join(folder, 'roles', 'bad.toml'), '[tools\n')
    const { roles, errors } = await readRoles(folder)
    expect(roles).toMatchObject([{ name: 'old', rest: { future: 1 }, tools: { read: 'yes', bash: 'no' } }])
    expect(errors).toEqual([expect.stringMatching(/^roles\/bad\.toml: /)])
    expect(roleToml(roles[0]!)).toContain('future = 1')
  })

  it('does not remove an unrelated unreadable role when saving', async () => {
    const folder = temp()
    mkdirSync(join(folder, 'roles'))
    writeFileSync(join(folder, 'roles', 'broken.toml'), '[tools\n')
    await writeRoles(folder, checkRoles([role('careful')]))
    expect(readFileSync(join(folder, 'roles', 'broken.toml'), 'utf8')).toBe('[tools\n')
    expect(() => readFileSync(join(folder, 'roles', 'broken.toml.removed'))).toThrow()
  })

  it("leave moka's hidden ones alone (the sandbox setup role)", async () => {
    const folder = temp()
    await writeSetupRole(folder)
    await writeRoles(folder, checkRoles([role('careful')]))
    expect((await readRoles(folder)).roles.map((r) => r.name)).toEqual(['careful'])
    await writeRoles(folder, [])
    expect(readFileSync(join(folder, 'roles', `${SETUP_ROLE}.toml`), 'utf8')).toContain('Managed by mokaccino')
    expect(() => checkRoles([role('_mine')])).toThrow(/"_"/)
  })

  it('are checked as the window sends them', () => {
    expect(() => checkRoles([role('a/b')])).toThrow(/name/)
    expect(() => checkRoles([role('a'), role('a')])).toThrow(/two roles/)
    expect(() => checkRoles([role('a', { tools: { read: 'maybe' } })])).toThrow(/tools/)
    expect(() => checkRoles([role('a', { color: 'red' })])).toThrow(/color/)
    expect(checkRoles([role('a', { bash_ask: [' git push ', ''] })])[0]!.bash_ask).toEqual(['git push'])
    expect(() => checkRoles([role('a', { rest: { prompt: 'mine' } })])).toThrow(/rest/)
    expect(() => checkRoles([role('a', { rest: { bash: { rules: {} } } })])).toThrow(/rest/)
    expect(checkRoles([role('a', { rest: { bash: { timeout: 10 } } })])[0]!.rest).toEqual({ bash: { timeout: 10 } })
  })

  it.skipIf(!MOKA_COMMAND)('as written, are what moka reads', async () => {
    const folder = temp()
    await writeRoles(folder, checkRoles([role('careful', { bash_deny: ['rm -rf /'], tool_timeout: 60 })]))
    const moka = new Moka({ command: MOKA_COMMAND, env: { ...process.env, MOKA_CONFIG_DIR: folder } })
    expect(await moka.check(temp())).toMatchObject({ ok: true, problems: [] })
  })
})

describe("a project's own roles", () => {
  const role = (name: string, change: object = {}) => ({
    name,
    description: 'd',
    prompt: 'p',
    color: '',
    require_sandbox: false,
    preserve_thinking: true,
    tool_timeout: 300,
    instruction_files: [],
    tools: { read: 'yes', write: 'no', edit: 'no', bash: 'no', ask: 'no' },
    mcps: {},
    bash_ask: [],
    bash_deny: [],
    rest: {},
    ...change,
  })

  it('are keyed as moka keys a project, its folder made with its path', async () => {
    // moka's projects.project_key('/home/joackim/software/mokaccino')
    expect(mokaProjectKey('/home/joackim/software/mokaccino')).toBe('mokaccino_fe58')
    const folder = temp()
    expect(await ensureMokaProject(folder, '/work/app')).toBe(mokaProjectKey('/work/app'))
    expect(readFileSync(join(folder, 'projects', mokaProjectKey('/work/app'), 'project.toml'), 'utf8')).toContain('path = "/work/app"')
  })

  it('are read beside the global ones, written in the project, and removed aside there', async () => {
    const folder = temp()
    const key = await ensureMokaProject(folder, '/work/app')
    const roles = checkRoles([role('careful'), role('careful', { scope: 'local', project: key, description: 'here' }), role('docs', { scope: 'local', project: key })])
    await writeRoles(folder, roles)
    expect((await readRoles(folder)).roles).toEqual(roles)
    expect(readFileSync(join(folder, 'projects', key, 'roles', 'careful.toml'), 'utf8')).toContain('description = "here"')
    await writeRoles(folder, roles.slice(0, 2))
    expect((await readRoles(folder)).roles.map((one) => `${one.project ?? ''}/${one.name}`)).toEqual(['/careful', `${key}/careful`])
    readFileSync(join(folder, 'projects', key, 'roles', 'docs.toml.removed'))
  })

  it('are one name a place, and go only in a project moka knows', async () => {
    expect(() => checkRoles([role('a', { scope: 'local', project: 'x_0000' }), role('a', { scope: 'local', project: 'x_0000' })])).toThrow('in one project')
    expect(() => checkRoles([role('a', { scope: 'local', project: '../x' })])).toThrow('bad project')
    await expect(writeRoles(temp(), checkRoles([role('a', { scope: 'local', project: 'nope_0000' })]))).rejects.toThrow('no such project')
  })
})

describe('context.toml', () => {
  it("holds only what differs from moka's defaults, and keeps the rest", async () => {
    const folder = temp()
    expect((await readContext(folder)).values.compact_at).toBe(0.8)
    writeFileSync(join(folder, 'context.toml'), '# mine\ncompact_at = 0.7\nsessions = 3\n')
    const { values, rest } = await readContext(folder)
    expect(values.compact_at).toBe(0.7)
    expect(rest).toEqual({ sessions: 3 })
    const text = contextToml(checkContext({ ...values, agents_md: false }), rest)
    expect(text).toContain('compact_at = 0.7')
    expect(text).toContain('agents_md = false')
    expect(text).not.toContain('max_files')
    expect(text).toContain('sessions = 3')
  })

  it('writes a corrected value over a mistyped known key', async () => {
    const folder = temp()
    writeFileSync(join(folder, 'context.toml'), 'compact_at = "bad"\nsessions = 3\n')
    const { values, rest } = await readContext(folder)
    writeFileSync(join(folder, 'context.toml'), contextToml(checkContext({ ...values, compact_at: 0.7 }), rest))
    const read = await readContext(folder)
    expect(read.values.compact_at).toBe(0.7)
    expect(read.rest).toEqual({ sessions: 3 })
  })

  it('is checked as the window sends it', () => {
    expect(() => checkContext({ compact_at: 1.5 })).toThrow(/share/)
    expect(checkContext({ compact_at_tokens: 400_000 }).compact_at_tokens).toBe(400_000)
    expect(() => checkContext({ compact_at_tokens: 1.5 })).toThrow(/whole/)
    expect(() => checkContext({ max_files: 2.5 })).toThrow(/whole/)
    expect(() => checkContext({ agents_md: 'yes' })).toThrow(/agents_md/)
    expect(() => checkContext({ theme: 'x' })).toThrow(/unknown/)
  })
})

describe('mcp.toml', () => {
  it('is read into the form and written back the same', async () => {
    const folder = temp()
    const servers = checkMcp([
      { name: 'files', type: 'stdio', command: 'npx', args: ['-y', 'server'], env: { TOKEN: '$T' }, rest: {} },
      { name: 'remote', type: 'http', url: 'https://mcp.example.com/mcp', headers: { Authorization: 'Bearer $T' }, tool_timeout: 60, rest: {} },
    ])
    writeFileSync(join(folder, 'mcp.toml'), mcpToml(servers))
    expect((await readMcp(folder)).servers).toEqual(servers)
    expect(() => checkMcp([{ name: 'x', type: 'stdio' }])).toThrow(/command/)
    expect(() => checkMcp([{ name: 'x', type: 'http', url: 'mcp.example.com' }])).toThrow(/address/)
    expect(() => checkMcp([{ name: 'x', type: 'stdio', command: 'true', tool_timeout: Infinity, rest: {} }])).toThrow(/timeout/)
    expect(() => checkMcp([{ name: 'x', type: 'stdio', command: 'true', rest: { command: 'other' } }])).toThrow(/rest/)
  })

  it.skipIf(!MOKA_COMMAND)('as written, is what moka reads', async () => {
    const folder = temp()
    writeFileSync(join(folder, 'mcp.toml'), mcpToml(checkMcp([{ name: 'files', type: 'stdio', command: 'true', args: ['x'], rest: {} }])))
    const moka = new Moka({ command: MOKA_COMMAND, env: { ...process.env, MOKA_CONFIG_DIR: folder } })
    expect(await moka.check(temp())).toMatchObject({ ok: true, problems: [] })
  })
})

describe("moka's config, watched", () => {
  it('tells a change once things settle, not moka’s own state', async () => {
    const folder = tempFolder('watch')
    mkdirSync(join(folder, 'sandboxes'))
    let told = 0
    const stop = watchConfig(folder, () => told++)
    try {
      writeFileSync(join(folder, 'state.toml'), 'last_server = "x"\n')
      await new Promise((resolve) => setTimeout(resolve, 600))
      expect(told).toBe(0)
      // One save writes several files: told once.
      writeFileSync(join(folder, 'sandboxes', 'a.toml'), 'type = "bubblewrap"\n')
      writeFileSync(join(folder, 'sandboxes', 'b.toml'), 'type = "bubblewrap"\n')
      await vi.waitFor(() => expect(told).toBe(1), { timeout: 3000 })
      await new Promise((resolve) => setTimeout(resolve, 500))
      expect(told).toBe(1)
    } finally {
      stop()
      rmSync(folder, { recursive: true, force: true })
    }
    // No folder: nothing to watch, no error.
    watchConfig(join(folder, 'gone'), () => told++)()
  })
})
