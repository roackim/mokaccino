/** Sandboxes in the settings: their files read and written, and what they mean for the tools. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { tempFolder } from './temp'
import { checkSandboxes, readSandboxes, writeSandboxes } from '../src/core/moka-files'
import { Moka } from '../src/core/moka'
import type { SandboxEntry } from '../src/shared'
import { buildCommand, buildStarter, isContainer, shellLine } from '../src/shared/sandbox-view'
import { MOKA_COMMAND } from './moka-env'

const temp = () => tempFolder('sandboxes')

function sandbox(change: Partial<SandboxEntry> = {}): SandboxEntry {
  return {
    name: 'box',
    scope: 'global',
    type: 'bubblewrap',
    description: '',
    network: false,
    image: '',
    dockerfile: '',
    run_args: [],
    instructions: '',
    rest: {},
    ...change,
  }
}

describe('sandbox files', () => {
  it('are read whole: global and per project, the build file next to them, comments kept on disk', async () => {
    const folder = temp()
    mkdirSync(join(folder, 'sandboxes'))
    writeFileSync(
      join(folder, 'sandboxes', 'py.toml'),
      '# mine\ntype = "podman"\nimage = "moka-py"\ndockerfile = "py.Containerfile"\nnetwork = true\nrun_args = ["--userns=keep-id"]\nfuture = 1\n',
    )
    writeFileSync(join(folder, 'sandboxes', 'py.Containerfile'), 'FROM python:3.12-slim\n')
    writeFileSync(join(folder, 'sandboxes', 'broken.toml'), 'type = \n')
    writeFileSync(join(folder, 'sandboxes', 'odd.toml'), 'type = "vm"\n')
    writeFileSync(join(folder, 'sandboxes', '_hidden.toml'), 'type = "bubblewrap"\n')
    mkdirSync(join(folder, 'projects', 'app_ab12', 'sandboxes'), { recursive: true })
    writeFileSync(join(folder, 'projects', 'app_ab12', 'project.toml'), 'path = "/work/app"\n')
    writeFileSync(join(folder, 'projects', 'app_ab12', 'sandboxes', 'mine.toml'), 'type = "bubblewrap"\ndescription = "only here"\n')

    const { sandboxes, files, errors } = await readSandboxes(folder)
    expect(sandboxes).toEqual([
      sandbox({
        name: 'py',
        type: 'podman',
        network: true,
        image: 'moka-py',
        dockerfile: 'py.Containerfile',
        run_args: ['--userns=keep-id'],
        rest: { future: 1 },
        build: 'FROM python:3.12-slim\n',
      }),
      sandbox({ name: 'mine', scope: 'local', project: 'app_ab12', description: 'only here' }),
    ])
    expect(files['sandboxes/py.toml']).toMatchObject({ file: 'sandboxes/py.toml', buildFile: 'sandboxes/py.Containerfile' })
    expect(files['sandboxes/py.toml']!.text).toContain('# mine')
    expect(files['projects/app_ab12/sandboxes/mine.toml']).toMatchObject({ file: 'projects/app_ab12/sandboxes/mine.toml', projectPath: '/work/app' })
    expect(errors).toHaveLength(2)
    expect(errors.join('\n')).toMatch(/broken\.toml/)
    expect(errors.join('\n')).toMatch(/odd\.toml: type is/)
  })

  it.skipIf(!MOKA_COMMAND)('are written only when they change; a removed one is set aside, a broken one left alone', async () => {
    const folder = temp()
    mkdirSync(join(folder, 'sandboxes'))
    const kept = '# hand-written\ntype = "bubblewrap"\n'
    writeFileSync(join(folder, 'sandboxes', 'kept.toml'), kept)
    writeFileSync(join(folder, 'sandboxes', 'gone.toml'), 'type = "bubblewrap"\n')
    writeFileSync(join(folder, 'sandboxes', 'broken.toml'), 'type = \n')
    writeFileSync(join(folder, 'sandboxes', 'py.toml'), 'type = "podman"\nimage = "moka-py"\ndockerfile = "py.Containerfile"\n')

    const changed = await writeSandboxes(
      folder,
      checkSandboxes([
        sandbox({ name: 'kept' }),
        sandbox({ name: 'py', type: 'podman', image: 'moka-py', dockerfile: 'py.Containerfile', network: true, build: 'FROM debian\n' }),
        sandbox({ name: 'new', run_args: ['--ro-bind', '/opt', '/opt', ''] }),
      ]),
    )
    expect(changed.sort()).toEqual(['gone', 'new', 'py'])
    expect(readFileSync(join(folder, 'sandboxes', 'kept.toml'), 'utf8')).toBe(kept)
    expect(existsSync(join(folder, 'sandboxes', 'kept.toml.bak'))).toBe(false)
    expect(existsSync(join(folder, 'sandboxes', 'gone.toml'))).toBe(false)
    expect(existsSync(join(folder, 'sandboxes', 'gone.toml.removed'))).toBe(true)
    expect(readFileSync(join(folder, 'sandboxes', 'broken.toml'), 'utf8')).toBe('type = \n')
    expect(readFileSync(join(folder, 'sandboxes', 'py.toml'), 'utf8')).toBe('type = "podman"\nimage = "moka-py"\ndockerfile = "py.Containerfile"\nnetwork = true\n')
    expect(existsSync(join(folder, 'sandboxes', 'py.toml.bak'))).toBe(true)
    expect(readFileSync(join(folder, 'sandboxes', 'py.Containerfile'), 'utf8')).toBe('FROM debian\n')
    const fresh = readFileSync(join(folder, 'sandboxes', 'new.toml'), 'utf8')
    expect(fresh).toContain('written by mokaccino')
    expect(fresh).toContain('run_args = [ "--ro-bind", "/opt", "/opt" ]')
    expect(fresh).not.toContain('image')

    // moka loads what was written.
    const moka = new Moka({ command: MOKA_COMMAND, env: { ...process.env, MOKA_CONFIG_DIR: folder } })
    const { items } = await moka.list(['sandboxes'], folder)
    expect(items.map((item) => (item as { name: string }).name).sort()).toEqual(['kept', 'new', 'py'])
  })

  it("keep the file's comments when a key changes", async () => {
    const folder = temp()
    mkdirSync(join(folder, 'sandboxes'))
    const text = '# GPU box\ntype = "podman" # the runtime\nimage = "moka-gpu"\nnetwork = false\nrun_args = [\n  "--device", "/dev/kfd",\n  # "-p", "127.0.0.1:8100:8100",\n]\n'
    writeFileSync(join(folder, 'sandboxes', 'gpu.toml'), text)
    const [gpu] = (await readSandboxes(folder)).sandboxes
    await writeSandboxes(folder, checkSandboxes([{ ...gpu!, network: true, description: 'ROCm', run_args: [...gpu!.run_args, '-p', '127.0.0.1:8100:8100'] }]))
    const now = readFileSync(join(folder, 'sandboxes', 'gpu.toml'), 'utf8')
    expect(now).toContain('# GPU box\ntype = "podman" # the runtime\n')
    expect(now).toContain('network = true\n')
    expect(now).toContain('description = "ROCm"\n')
    expect(now).toContain('  "--device", "/dev/kfd",\n  "-p", "127.0.0.1:8100:8100",\n')
    // The description cleared: its line goes, the rest stays.
    const [again] = (await readSandboxes(folder)).sandboxes
    await writeSandboxes(folder, checkSandboxes([{ ...again!, description: '' }]))
    expect(readFileSync(join(folder, 'sandboxes', 'gpu.toml'), 'utf8')).not.toContain('description')
  })

  it('refuse what moka would not take', () => {
    expect(() => checkSandboxes([sandbox({ name: '-x' })])).toThrow('letters')
    expect(() => checkSandboxes([sandbox(), sandbox()])).toThrow('two sandboxes')
    // A project's own may share a global one's name (moka takes it there); not twice in one place.
    const local = sandbox({ scope: 'local', project: 'app_ab12' })
    expect(checkSandboxes([sandbox(), local]).map((one) => one.scope)).toEqual(['global', 'local'])
    expect(() => checkSandboxes([local, local])).toThrow('in one project')
    expect(() => checkSandboxes([sandbox({ type: 'vm' as never })])).toThrow('type')
    expect(() => checkSandboxes([sandbox({ image: 'a b' })])).toThrow('spaces')
    expect(() => checkSandboxes([sandbox({ image: '-evil' })])).toThrow('image')
    expect(() => checkSandboxes([sandbox({ image: 'a\nb' })])).toThrow('image')
    expect(() => checkSandboxes([sandbox({ dockerfile: 'a\0b' })])).toThrow('dockerfile')
    expect(() => checkSandboxes([sandbox({ scope: 'local', project: '../x' })])).toThrow('project')
    expect(() => checkSandboxes([sandbox({ rest: { type: 'x' } })])).toThrow('rest')
  })

  it('write a local one only in a project moka knows, before writing any file', async () => {
    const folder = temp()
    await expect(
      writeSandboxes(folder, [sandbox({ name: 'valid' }), sandbox({ scope: 'local', project: 'nope_0000' })]),
    ).rejects.toThrow('no such project')
    expect(() => readFileSync(join(folder, 'sandboxes', 'valid.toml'))).toThrow()
  })
})

describe('what a sandbox means', () => {
  it('quotes a shell line, recognizes containers, and starts a build file', () => {
    expect(shellLine(['echo', "it's", 'a b'])).toBe(`echo 'it'\\''s' 'a b'`)
    expect(shellLine(['podman', 'build', '-t', 'foo>bar', '-f', '$(id)'])).toBe(`podman build -t 'foo>bar' -f '$(id)'`)
    expect(isContainer('podman')).toBe(true)
    expect(isContainer('docker')).toBe(true)
    expect(isContainer('bubblewrap')).toBe(false)
    expect(buildStarter('py')).toContain('# build it from the Sandboxes panel, or ask the agent.')
    expect(buildStarter('py')).toContain('FROM python:3.12-slim\n')
  })

  it('builds from the file next to it', () => {
    expect(buildCommand(sandbox({ type: 'podman', image: 'moka-py', dockerfile: 'py.Containerfile' }), '/c/sandboxes')).toEqual([
      'podman', 'build', '-t', 'moka-py', '--label', 'moka.sandbox=box', '-f', '/c/sandboxes/py.Containerfile', '/c/sandboxes',
    ])
    expect(buildCommand(sandbox({ type: 'podman', image: 'moka-py' }), '/c')).toBeUndefined()
    expect(buildCommand(sandbox(), '/c')).toBeUndefined()
  })

  it("write a project's copy of a global one beside it, and remove only what is gone", async () => {
    const folder = tempFolder('sandboxes')
    mkdirSync(join(folder, 'projects', 'app_ab12'), { recursive: true })
    const global = sandbox({ description: 'everywhere' })
    const copy = sandbox({ scope: 'local', project: 'app_ab12', description: 'here', network: true })
    await writeSandboxes(folder, checkSandboxes([global, copy]))
    const read = await readSandboxes(folder)
    expect(read.sandboxes.map((one) => [one.scope, one.description])).toEqual([['global', 'everywhere'], ['local', 'here']])
    expect(Object.keys(read.files)).toEqual([`sandboxes/${global.name}.toml`, `projects/app_ab12/sandboxes/${global.name}.toml`])
    await writeSandboxes(folder, checkSandboxes([global]))
    expect((await readSandboxes(folder)).sandboxes.map((one) => one.scope)).toEqual(['global'])
  })
})
