/**
 * A trace of what failed, for a report to be followed back: one line a
 * failure, appended to `mokaccino.log` in the state folder (main sets it),
 * kept small (past `LOG_MAX`, the file goes to `.old` and starts again).
 * Logging never fails the caller: a log that cannot be written is dropped.
 */
import { appendFile, mkdir, rename, stat } from 'node:fs/promises'
import { dirname } from 'node:path'

/** Past this size (bytes), the log starts again (the last one kept as `.old`). */
export const LOG_MAX = 1024 * 1024

let file: string | undefined
let writing: Promise<void> = Promise.resolve()

/** Where the log goes; none: nowhere (tests). */
export function logTo(path: string | undefined): void {
  file = path
}

/** One line: when, where, what (an error's stack's first lines, else its message). */
export function logLine(where: string, what: unknown): string {
  const text =
    what instanceof Error ? (what.stack ?? what.message).split('\n').slice(0, 4).join(' | ') : String(what)
  return `${new Date().toISOString()} [${where}] ${text.replace(/\s*\n\s*/g, ' | ')}\n`
}

/** Writes `what` to the log, after the lines before it. Resolves once written (or dropped). */
export function log(where: string, what: unknown): Promise<void> {
  const path = file
  if (!path) return Promise.resolve()
  const line = logLine(where, what)
  writing = writing.then(async () => {
    try {
      await mkdir(dirname(path), { recursive: true })
      if (((await stat(path).catch(() => undefined))?.size ?? 0) > LOG_MAX) await rename(path, `${path}.old`)
      await appendFile(path, line, 'utf8')
    } catch {
      // a log that cannot be written is no failure of what it was told
    }
  })
  return writing
}

/** A catch handler that logs (as `where`) and swallows: for the failures nothing waits on. */
export const logged =
  (where: string) =>
  (error: unknown): undefined => {
    void log(where, error)
    return undefined
  }
