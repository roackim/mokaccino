import { chmodSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeAtomic } from '../src/core/atomic'
import { writeConfigFile } from '../src/core/moka-files'

let folder: string
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'mokaccino-atomic-'))))
afterEach(() => rmSync(folder, { recursive: true, force: true }))

describe("mokaccino's own files, written all or nothing", () => {
  it('ends whole when two writes of one file run at once', async () => {
    const file = join(folder, 'deep', 'sandboxes', 'box.toml')
    const one = 'a = "' + 'x'.repeat(2_000_000) + '"\n'
    const two = 'b = "' + 'y'.repeat(10) + '"\n'
    for (let n = 0; n < 20; n++) {
      await Promise.all([writeConfigFile(folder, 'deep/sandboxes/box.toml', one), writeAtomic(file, two)])
      expect([one, two]).toContain(readFileSync(file, 'utf8'))
    }
    // Nothing left beside it but the backup.
    expect(readdirSync(join(folder, 'deep', 'sandboxes')).sort()).toEqual(['box.toml', 'box.toml.bak'])
  })

  it('keeps the previous file as .bak when asked', async () => {
    const file = join(folder, 'servers.toml')
    writeFileSync(file, 'old\n')
    await writeAtomic(file, 'new\n', { backup: true })
    expect(readFileSync(`${file}.bak`, 'utf8')).toBe('old\n')
    expect(readFileSync(file, 'utf8')).toBe('new\n')
  })

  it('keeps a private file mode when replacing it', async () => {
    const file = join(folder, 'servers.toml')
    writeFileSync(file, 'old\n', { mode: 0o600 })
    chmodSync(file, 0o600)
    await writeAtomic(file, 'new\n')
    expect(statSync(file).mode & 0o777).toBe(0o600)
  })
})
