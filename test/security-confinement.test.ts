import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { MOKA_FILES } from '../src/shared'
import { RemoteMoka } from '../src/core/remote'
import { HostStore, Store, type SessionMeta } from '../src/core/store'
import { env, open, useCore } from './core-env'
import { tempFolder } from './temp'

useCore()

const meta = (): SessionMeta => ({
  project: { host: 'local', path: '/tmp/project' },
  settings: {},
  created: new Date().toISOString(),
  updated: new Date().toISOString(),
})

describe('MOKA_FILES confinement', () => {
  it('rejects servers.toml and mcp.toml, and marks only the edited sandbox', async () => {
    const core = await open()
    const config = join(env.root, 'config')
    mkdirSync(join(config, 'sandboxes'), { recursive: true })
    writeFileSync(join(config, 'sandboxes', 'box.toml'), 'type = "bubblewrap"\n')

    await expect(core.bytes(MOKA_FILES, 'servers.toml')).rejects.toThrow('outside sandboxes')
    await expect(core.bytes(MOKA_FILES, 'mcp.toml')).rejects.toThrow('outside sandboxes')
    await expect(core.bytes(MOKA_FILES, 'sandboxes/../servers.toml')).rejects.toThrow('outside sandboxes')
    await expect(
      core.change(MOKA_FILES, { op: 'save', path: 'servers.toml', data: Buffer.from('x').toString('base64') }),
    ).rejects.toThrow('outside sandboxes')
    await expect(
      core.change(MOKA_FILES, { op: 'save', path: 'mcp.toml', data: Buffer.from('x').toString('base64') }),
    ).rejects.toThrow('outside sandboxes')

    const changed: string[][] = []
    vi.spyOn(core, 'sandboxesChanged').mockImplementation((names) => void changed.push(names))
    await core.change(MOKA_FILES, {
      op: 'save',
      path: 'sandboxes/box.toml',
      data: Buffer.from('type = "podman"\n').toString('base64'),
    })
    expect(changed).toEqual([['box']])
  })
})

describe('session id confinement', () => {
  it('Store rejects invalid ids', async () => {
    const store = new Store(tempFolder('store'))
    await expect(store.saveSession('../escape', meta())).rejects.toThrow('bad session id')
    await expect(store.removeSession('../escape')).rejects.toThrow('bad session id')
    expect(() => store.conversation('../escape')).toThrow('bad session id')
    expect(() => store.conversation('')).toThrow('bad session id')
  })

  it('HostStore rejects invalid ids', async () => {
    const host = new HostStore(new RemoteMoka({ host: 'buddy', bundle: tempFolder('bundle') }))
    await expect(host.saveSession('../escape', meta())).rejects.toThrow('bad session id')
    await expect(host.removeSession('../escape')).rejects.toThrow('bad session id')
    expect(() => host.conversation('../escape')).toThrow('bad session id')
  })
})

describe('remote-start.py server confinement', () => {
  it('rejects paths outside ~/.mokaccino-server, including symlink escapes', () => {
    const home = tempFolder('remote-start')
    const server = join(home, '.mokaccino-server')
    mkdirSync(server, { recursive: true })
    symlinkSync('/etc/passwd', join(server, 'escape'))
    const run = (request: Record<string, unknown>) =>
      spawnSync('python3', ['-I', join(process.cwd(), 'scripts', 'remote-start.py')], {
        input: JSON.stringify(request) + '\n',
        encoding: 'utf8',
        env: { ...process.env, HOME: home },
      })

    for (const request of [
      { op: 'read', path: '/etc/passwd' },
      { op: 'write', path: '/etc/passwd', text: 'x' },
      { op: 'remove', path: '/etc/passwd' },
      { op: 'texts', path: '/etc' },
      { op: 'read', path: 'escape' },
    ]) {
      const result = run(request)
      expect(result.status, request.op).toBe(4)
      expect(result.stderr, request.op).toContain('outside the server')
    }
  })

  it('serializes concurrent config syncs without corrupting config directories', async () => {
    const home = tempFolder('remote-start-config')
    const script = join(process.cwd(), 'scripts', 'remote-start.py')
    const sync = (n: number) =>
      new Promise<{ code: number | null; stderr: string }>((resolve) => {
        const child = spawn('python3', ['-I', script], {
          stdio: ['pipe', 'pipe', 'pipe'],
          env: { ...process.env, HOME: home },
        })
        let stderr = ''
        child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')))
        child.once('close', (code) => resolve({ code, stderr }))
        child.stdin.end(
          JSON.stringify({
            op: 'config',
            files: {
              'servers.toml': `[servers.s${n}]\ntype = "llamacpp"\n`,
              'roles/a.toml': `prompt = "role ${n}"\n`,
              'sandboxes/b.toml': `type = "bubblewrap"\n`,
            },
          }) + '\n',
        )
      })
    const results = await Promise.all(Array.from({ length: 8 }, (_, index) => sync(index)))
    for (const result of results) {
      expect(result.stderr).toBe('')
      expect(result.code).toBe(0)
    }
    const config = join(home, '.mokaccino-server', 'config')
    expect(readFileSync(join(config, 'servers.toml'), 'utf8')).toMatch(/\[servers\.s\d+\]/)
    expect(readFileSync(join(config, 'roles', 'a.toml'), 'utf8')).toMatch(/prompt = "role \d+"/)
    expect(readFileSync(join(config, 'sandboxes', 'b.toml'), 'utf8')).toBe('type = "bubblewrap"\n')
  })
})
