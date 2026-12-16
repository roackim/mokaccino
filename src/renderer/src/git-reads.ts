/**
 * What a commit's tab reads (its message, its files, a file's diff), kept
 * (git-cache.ts); and the same read ahead, for the commits next to the one
 * open in History.
 */
import { projectKey, WORKTREE, type ChangedFile, type CommitInfo, type Project } from '../../shared'
import { api } from './api'
import { commits, comparisons, diffs, fixedRev } from './git-cache'
import { addedDiff, decodeText } from './views'

/** Lines changed past which a file's diff waits to be asked for (a generated file, most likely). */
export const BIG = 5000

/** The two sides of a comparison: the reference (null: before the first commit), the compared. */
export type Sides = { base: string | null; compared: string }

/** A file's whole text as a unified diff, every line removed (a new file, seen from the other side). */
function removedDiff(path: string, text: string): string {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  return `--- a/${path}\n+++ /dev/null\n@@ -1,${lines.length} +0,0 @@\n${lines.map((line) => `-${line}`).join('\n')}\n`
}

/** One file's diff between two sides: git's, or a new file's whole text (added, or removed seen from the other side). */
export async function readDiff(project: Project, sides: Sides, file: ChangedFile): Promise<string> {
  if (file.untracked) {
    const read = await api.bytes(project, file.path)
    const text = read.data === undefined ? null : decodeText(read.data)
    if (text === null) return ''
    return sides.compared === WORKTREE ? addedDiff(file.path, text) : removedDiff(file.path, text)
  }
  return (await api.compared(project, sides.base, sides.compared, file.path, file.from)) ?? ''
}

/** A commit's whole message, kept by hash (the files on disk: none). */
export function readCommit(project: Project, hash: string): Promise<CommitInfo | null> {
  if (hash === WORKTREE) return Promise.resolve(null)
  const key = `${projectKey(project)}\0${hash}`
  if (commits.has(key)) return Promise.resolve(commits.get(key)!)
  return api.commit(project, hash).then(
    (commit) => {
      if (fixedRev(hash)) commits.set(key, commit)
      return commit
    },
    () => null,
  )
}

/**
 * Reads ahead what opening `hash` would read (its message, its files, the
 * first one's diff), kept: History's next and previous commit open at once.
 * Commits by hash only: what they hold never changes.
 */
export async function readAhead(project: Project, hash: string, parent: string | null | undefined): Promise<void> {
  if (!fixedRev(hash) || parent === undefined || !fixedRev(parent)) return
  void readCommit(project, hash)
  const key = `${projectKey(project)}\0${parent}\0${hash}`
  const files = comparisons.has(key) ? comparisons.get(key)! : await api.comparison(project, parent, hash).catch(() => undefined)
  if (files === undefined) return
  comparisons.set(key, files)
  const first = files?.[0]
  if (!first || first.binary || first.added + first.removed > BIG) return
  const diffKey = `${key}\0${first.from ?? ''}\0${first.path}`
  if (diffs.has(diffKey)) return
  const diff = await readDiff(project, { base: parent, compared: hash }, first).catch(() => undefined)
  if (diff !== undefined) diffs.set(diffKey, diff)
}
