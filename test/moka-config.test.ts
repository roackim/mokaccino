import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { MOKA_COMMAND } from './moka-env'
import { freshMokaConfig, importMokaConfig, Moka, mokaConfigDir, mokaSetup, userMokaConfigDir } from '../src/core'

const temp = () => mkdtempSync(join(tmpdir(), 'mokaccino-config-'))

describe("mokaccino's moka config folder", () => {
  it('lives under mokaccino, and the user’s own is MOKA_CONFIG_DIR or ~/.config/moka', () => {
    expect(mokaConfigDir('/c')).toBe('/c/mokaccino/moka')
    expect(userMokaConfigDir({ MOKA_CONFIG_DIR: '/mine' })).toBe('/mine')
    expect(userMokaConfigDir({ XDG_CONFIG_HOME: '/x' })).toBe('/x/moka')
  })

  it('is offered for import once, when the user has a moka config', async () => {
    const root = temp()
    const folder = join(root, 'mokaccino', 'moka')
    const source = join(root, 'moka')
    expect(await mokaSetup(folder, source)).toBe('fresh')
    mkdirSync(source)
    expect(await mokaSetup(folder, source)).toBe('offer')
    await freshMokaConfig(folder)
    expect(await mokaSetup(folder, source)).toBe('ready')
  })

  it('imports the forms’ files and the sandboxes, nothing else, and leaves the source alone', async () => {
    const root = temp()
    const source = join(root, 'moka')
    mkdirSync(join(source, 'roles'), { recursive: true })
    mkdirSync(join(source, 'projects', 'alpha_1a2b', 'sandboxes'), { recursive: true })
    writeFileSync(join(source, 'servers.toml'), '[servers.deepseek]\napi_key = "$DEEPSEEK_API_KEY"\n')
    writeFileSync(join(source, 'roles', 'mine.toml'), 'description = "mine"\n')
    writeFileSync(join(source, 'projects', 'alpha_1a2b', 'sandboxes', 'box.toml'), 'type = "podman"\n')
    writeFileSync(join(source, 'ui.toml'), 'padding = 2\n')
    writeFileSync(join(source, 'state.toml'), 'last_server = "deepseek"\n')
    const folder = join(root, 'mokaccino', 'moka')
    await importMokaConfig(source, folder)
    expect(readdirSync(folder).sort()).toEqual(['projects', 'roles', 'servers.toml'])
    expect(readFileSync(join(folder, 'roles', 'mine.toml'), 'utf8')).toBe('description = "mine"\n')
    expect(existsSync(join(folder, 'projects', 'alpha_1a2b', 'sandboxes', 'box.toml'))).toBe(true)
    expect(readdirSync(join(root, 'mokaccino'))).toEqual(['moka'])
    expect(readdirSync(source).sort()).toEqual(['projects', 'roles', 'servers.toml', 'state.toml', 'ui.toml'])
  })

  it.skipIf(!MOKA_COMMAND)('is filled by moka, and checked by it', async () => {
    const folder = join(temp(), 'moka')
    const env = { ...process.env, MOKA_CONFIG_DIR: folder }
    const moka = new Moka({ command: MOKA_COMMAND, env })
    const project = temp()
    const fresh = await moka.check(project)
    expect(fresh.ok).toBe(true)
    expect(existsSync(join(folder, 'roles'))).toBe(true)
    writeFileSync(join(folder, 'servers.toml'), '[servers.x]\ntype = "deepseek"\napi_key = "$MOKACCINO_TEST_UNSET_KEY"\n')
    const checked = await moka.check(project)
    expect(checked.ok).toBe(false)
    expect(checked.problems).toContainEqual({ file: 'servers.toml', section: 'servers.x', message: expect.stringContaining('MOKACCINO_TEST_UNSET_KEY') })
  })
})
