/**
 * mokaccino's moka config as the settings use it (core/moka-settings.ts),
 * with the real moka checking it: read, saved over what was read only,
 * the sessions told.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Moka } from '../src/core/moka'
import { MokaSettings } from '../src/core/moka-settings'
import { aboutServer, CHANGED_ON_DISK, withoutSection, type ServerEntry } from '../src/shared'
import { MOKA_COMMAND } from './moka-env'

let folder: string
let told: string[]
let settings: MokaSettings

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'mokaccino-settings-'))
  told = []
  const moka = new Moka({ command: MOKA_COMMAND, env: { ...process.env, MOKA_CONFIG_DIR: folder } })
  settings = new MokaSettings({
    moka,
    folder,
    configChanged: () => told.push('config'),
    sandboxesChanged: (changed) => told.push(`sandboxes: ${changed.join(',')}`),
  })
})
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const server = (name: string): ServerEntry => ({ name, type: 'llamacpp', base_url: 'http://127.0.0.1:9/v1', rest: {} })

describe.skipIf(!MOKA_COMMAND)("mokaccino's moka config, for the settings", () => {
  it('saves a part over what was read, gives it back, and tells the sessions', async () => {
    const read = await settings.config()
    expect(read.folder).toBe(folder)
    const base = JSON.stringify(read.servers)
    const saved = await settings.save('servers', [server('one')], base)
    expect((saved.part as ServerEntry[]).map((one) => one.name)).toEqual(['one'])
    expect(readFileSync(join(folder, 'servers.toml'), 'utf8')).toContain('[servers.one]')
    expect(told).toEqual(['config'])
    // The file changed since that read (the agent, a hand edit): refused, nothing written.
    writeFileSync(join(folder, 'servers.toml'), readFileSync(join(folder, 'servers.toml'), 'utf8').replace('[servers.one]', '[servers.theirs]'))
    await expect(settings.save('servers', [server('mine')], JSON.stringify(saved.part))).rejects.toThrow(CHANGED_ON_DISK)
    expect(readFileSync(join(folder, 'servers.toml'), 'utf8')).toContain('[servers.theirs]')
    // No base: written whatever is there (the user's "Save over").
    await settings.save('servers', [server('mine')])
    expect(readFileSync(join(folder, 'servers.toml'), 'utf8')).toContain('[servers.mine]')
    await expect(settings.save('nothing', [])).rejects.toThrow('unknown part')
  })

  it('serializes saves so an old base cannot overwrite a newer one', async () => {
    const read = await settings.config()
    const base = JSON.stringify(read.servers)
    const first = settings.save('servers', [server('one')], base)
    const second = settings.save('servers', [server('two')], base)
    const results = await Promise.allSettled([first, second])
    expect(results[0].status).toBe('fulfilled')
    expect(results[1].status).toBe('rejected')
    if (results[1].status === 'rejected') expect((results[1].reason as Error).message).toBe(CHANGED_ON_DISK)
    const text = readFileSync(join(folder, 'servers.toml'), 'utf8')
    expect(text).toContain('[servers.one]')
    expect(text).not.toContain('[servers.two]')
  })

  it("tells a server's problems by their section, not their words", async () => {
    writeFileSync(join(folder, 'servers.toml'), '[servers.one]\ntype = "llamacpp"\napi_key = "$MOKACCINO_TEST_NO_SUCH_KEY"\n')
    const problems = await settings.check()
    const one = problems.find((problem) => aboutServer(problem, 'one'))
    expect(one?.section).toBe('servers.one')
    expect(withoutSection(one!)).toBe('api_key: $MOKACCINO_TEST_NO_SUCH_KEY is not set')
    expect(problems.some((problem) => aboutServer(problem, 'on'))).toBe(false)
  })

  it('keys a project, making its folder only when asked', async () => {
    const key = await settings.project(folder, 'local', false)
    expect(key).toMatch(/\S/)
    expect(await settings.project(folder, 'local', true)).toBe(key)
    await expect(settings.project('relative', 'local', false)).rejects.toThrow('bad project')
  })
})
