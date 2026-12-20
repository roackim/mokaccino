import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { log, logged, logLine, logTo, LOG_MAX } from '../src/core/log'

let folder: string
afterEach(() => {
  logTo(undefined)
  rmSync(folder, { recursive: true, force: true })
})

describe("mokaccino's log", () => {
  it('writes one line a failure, in order, and swallows for the caller', async () => {
    folder = mkdtempSync(join(tmpdir(), 'mokaccino-log-'))
    const file = join(folder, 'mokaccino.log')
    logTo(file)
    void log('one', 'first\nsecond')
    expect(logged('two')(new Error('broken'))).toBeUndefined()
    await log('three', 42)
    const lines = readFileSync(file, 'utf8').trimEnd().split('\n')
    expect(lines).toHaveLength(3)
    expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\dT.* \[one\] first \| second$/)
    expect(lines[1]).toMatch(/\[two\] Error: broken \| +at /)
    expect(lines[2]).toMatch(/\[three\] 42$/)
  })

  it('makes the parent folder on a fresh install', async () => {
    folder = mkdtempSync(join(tmpdir(), 'mokaccino-log-'))
    const file = join(folder, 'state', 'mokaccino', 'mokaccino.log')
    logTo(file)
    await log('startup', 'fresh')
    expect(readFileSync(file, 'utf8')).toMatch(/^\S+ \[startup\] fresh\n$/)
  })

  it('starts again past its size, the last kept as .old; nowhere set or unwritable: no failure', async () => {
    folder = mkdtempSync(join(tmpdir(), 'mokaccino-log-'))
    const file = join(folder, 'mokaccino.log')
    writeFileSync(file, 'x'.repeat(LOG_MAX + 1))
    logTo(file)
    await log('after', 'new')
    expect(readFileSync(file, 'utf8')).toMatch(/^\S+ \[after\] new\n$/)
    expect(existsSync(`${file}.old`)).toBe(true)
    const blocked = join(folder, 'not-a-folder')
    writeFileSync(blocked, 'x')
    logTo(join(blocked, 'mokaccino.log'))
    await expect(log('x', 'y')).resolves.toBeUndefined()
    logTo(undefined)
    await expect(log('x', 'y')).resolves.toBeUndefined()
    expect(logLine('w', new Error('e'))).toContain('[w] Error: e')
  })
})
