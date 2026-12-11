/**
 * A temporary folder for one test, removed once the test ends (passed or
 * not). Call it inside a test.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { onTestFinished } from 'vitest'

export function tempFolder(name: string): string {
  const folder = mkdtempSync(join(tmpdir(), `mokaccino-${name}-`))
  onTestFinished(() => rmSync(folder, { recursive: true, force: true }))
  return folder
}
