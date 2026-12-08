/**
 * A project's own files, read for the workspace (FOUNDATIONAL_DECISIONS.md,
 * "The workspace"): a folder's entries, a file's bytes, the repository's
 * state. Read only, and never outside the project's folder: a path that
 * leaves it, by `..` or by a link, is refused.
 *
 * This file holds the local way and what both ways share; a remote host
 * does the same in `scripts/remote-start.py` (`entries`, `bytes`, `git`).
 */
import { spawn } from 'node:child_process'
import { open, readdir, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, normalize, sep } from 'node:path'
import type { DirEntry, FileBytes, GitFile, GitState } from './events'

export type { DirEntry, FileBytes, GitFile, GitState }

/** Never listed: git's own folder. */
export const HIDDEN = ['.git']

/** The largest file read whole (bigger ones say only their size). */
export const READ_LIMIT = 10 * 1024 * 1024

/** git's arguments for the state, the same on any host. */
export const GIT_STATUS = ['status', '--porcelain=v2', '--branch', '-z', '--ignored=matching']

/** git's arguments for one file against the last commit. */
export function gitDiffArgs(path: string): string[] {
  return ['diff', '--no-color', '--no-ext-diff', 'HEAD', '--', relativeInside(path)]
}

/**
 * A path relative to the project, cleaned: no leading `/`, no `.` or
 * `..` parts. Throws when it would leave the project.
 */
export function relativeInside(path: string): string {
  if (isAbsolute(path)) throw new Error(`not a path in the project: ${path}`)
  const clean = normalize(path || '.')
  if (clean === '..' || clean.startsWith(`..${sep}`)) throw new Error(`outside the project: ${path}`)
  return clean === '.' ? '' : clean.replace(/\/$/, '')
}

/** `path` in `root`, links resolved; throws when it ends up outside. */
async function resolveInside(root: string, path: string): Promise<string> {
  const base = await realpath(root)
  const full = await realpath(join(base, relativeInside(path)))
  if (full !== base && !full.startsWith(base + sep)) throw new Error(`outside the project: ${path}`)
  return full
}

/** A folder's entries, folders first, then by name. */
export async function localEntries(root: string, path: string): Promise<DirEntry[]> {
  const folder = await resolveInside(root, path)
  const entries = await readdir(folder, { withFileTypes: true })
  const listed = await Promise.all(
    entries.filter((entry) => !HIDDEN.includes(entry.name)).map(async (entry) => {
      let dir = entry.isDirectory()
      // A link: what it points to, when that is a folder.
      if (entry.isSymbolicLink()) dir = await stat(join(folder, entry.name)).then((target) => target.isDirectory(), () => false)
      return { name: entry.name, dir }
    }),
  )
  return sortEntries(listed)
}

export function sortEntries(entries: DirEntry[]): DirEntry[] {
  return entries.sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1))
}

/** A file's bytes, unless it is over `READ_LIMIT`. */
export async function localBytes(root: string, path: string): Promise<FileBytes> {
  const full = await resolveInside(root, path)
  const file = await open(full, 'r')
  try {
    const { size, isFile } = await file.stat().then((info) => ({ size: info.size, isFile: info.isFile() }))
    if (!isFile) throw new Error(`not a file: ${path}`)
    if (size > READ_LIMIT) return { size }
    return { size, data: (await file.readFile()).toString('base64') }
  } finally {
    await file.close()
  }
}

/** Runs git in `root`: its output, or null when git is missing or fails (not a repository). */
export function localGit(root: string, args: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const child = spawn('git', ['-C', root, ...args], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })
    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => resolve(null))
    child.on('close', (code) => resolve(code === 0 ? Buffer.concat(chunks).toString('utf8') : null))
  })
}

/** `git status --porcelain=v2 --branch -z --ignored=matching`, read. */
export function parseGitStatus(output: string): GitState {
  const state: GitState = { branch: null, ahead: 0, behind: 0, files: [], ignored: [] }
  const records = output.split('\0')
  for (let index = 0; index < records.length; index++) {
    const record = records[index]!
    if (!record) continue
    if (record.startsWith('# branch.head ')) {
      const head = record.slice('# branch.head '.length)
      state.branch = head === '(detached)' ? null : head
    } else if (record.startsWith('# branch.ab ')) {
      const [ahead, behind] = record.slice('# branch.ab '.length).split(' ')
      state.ahead = Math.abs(Number(ahead) || 0)
      state.behind = Math.abs(Number(behind) || 0)
    } else if (record.startsWith('1 ')) {
      const parts = record.split(' ')
      state.files.push({ path: parts.slice(8).join(' '), status: letter(parts[1]!) })
    } else if (record.startsWith('2 ')) {
      // A rename or copy: its old path is the next record.
      const parts = record.split(' ')
      state.files.push({ path: parts.slice(9).join(' '), status: 'R', from: records[++index] })
    } else if (record.startsWith('u ')) {
      state.files.push({ path: record.split(' ').slice(10).join(' '), status: 'U' })
    } else if (record.startsWith('? ')) {
      state.files.push({ path: record.slice(2), status: '?' })
    } else if (record.startsWith('! ')) {
      state.ignored.push(record.slice(2))
    }
  }
  return state
}

/** One letter for a file's two (index, work tree): the work tree's change shows first. */
function letter(xy: string): GitFile['status'] {
  const [index, tree] = [xy[0], xy[1]]
  const one = tree && tree !== '.' ? tree : index
  if (one === 'A' || one === 'D' || one === 'R') return one
  if (one === 'C') return 'A'
  return 'M'
}
