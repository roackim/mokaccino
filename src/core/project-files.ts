/**
 * A project's own files, read for the workspace (FOUNDATIONAL_DECISIONS.md,
 * "The workspace"): a folder's entries, a file's bytes, the repository's
 * state; the file tree's operations (create, move, copy, delete) and an
 * editor's save. Never outside the project's folder: a path that
 * leaves it, by `..` or by a link, is refused.
 *
 * This file holds the local way and what both ways share; a remote host
 * does the same in `scripts/remote-start.py` (`entries`, `bytes`, `git`,
 * `change`).
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, normalize, sep } from 'node:path'
import type { DirEntry, FileBytes, FileChange, GitFile, GitState } from './events'

export type { DirEntry, FileBytes, FileChange, GitFile, GitState }

/** Never listed: git's own folder. */
export const HIDDEN = ['.git']

/** The largest file read whole (bigger ones say only their size). */
export const READ_LIMIT = 10 * 1024 * 1024

/** The largest file taken in from outside (`add`: a pasted screenshot, a file dropped). */
export const ADD_LIMIT = 32 * 1024 * 1024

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

/**
 * An entry of the project, its folder's links resolved but not its own name
 * (a link is moved, copied or deleted as a link). Its name is one plain
 * name, never git's folder; throws when its folder leaves the project.
 */
async function itemInside(root: string, path: string): Promise<string> {
  const clean = relativeInside(path)
  const name = basename(clean)
  if (!clean || name === '.' || name === '..') throw new Error(`not an entry of the project: ${path}`)
  if (HIDDEN.includes(name)) throw new Error(`${name} is left alone`)
  return join(await resolveInside(root, dirname(clean)), name)
}

const exists = (full: string) => lstat(full).then(() => true, () => false)

/** "a.txt" → "a copy.txt", then "a copy 2.txt"…: the first not in `taken`. As `free_name` in remote-start.py. */
export async function freeName(name: string, taken: (name: string) => boolean | Promise<boolean>): Promise<string> {
  if (!(await taken(name))) return name
  const dot = name.lastIndexOf('.')
  const [stem, extension] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, '']
  for (let count = 1; ; count++) {
    const tried = `${stem} copy${count > 1 ? ` ${count}` : ''}${extension}`
    if (!(await taken(tried))) return tried
  }
}

/** A file operation, checked: what the window sends is not trusted. */
export function readChange(value: unknown): FileChange {
  const change = (value ?? {}) as Record<string, unknown>
  const text = (key: string) => {
    if (typeof change[key] !== 'string') throw new Error(`a file operation needs ${key}`)
    return change[key] as string
  }
  switch (change['op']) {
    case 'create':
      return { op: 'create', path: text('path'), dir: change['dir'] === true }
    case 'move':
      return { op: 'move', from: text('from'), to: text('to') }
    case 'copy':
      return { op: 'copy', from: text('from'), into: text('into') }
    case 'add': {
      const data = text('data')
      if (data.length > Math.ceil(ADD_LIMIT / 3) * 4) throw new Error(`too big: over ${ADD_LIMIT / 1024 / 1024} MB`)
      return { op: 'add', into: text('into'), name: text('name'), data }
    }
    case 'delete':
      return { op: 'delete', path: text('path'), trash: change['trash'] === true }
    case 'save': {
      const data = text('data')
      if (data.length > Math.ceil(READ_LIMIT / 3) * 4) throw new Error(`too big: over ${READ_LIMIT / 1024 / 1024} MB`)
      const base = change['base']
      if (base !== undefined && (typeof base !== 'string' || !/^[0-9a-f]{64}$/.test(base))) throw new Error('a save needs base as a SHA-256')
      return { op: 'save', path: text('path'), data, ...(base !== undefined && { base }) }
    }
    default:
      throw new Error(`not a file operation: ${String(change['op'])}`)
  }
}

/**
 * A file operation in the project at `root`; nothing overwritten. Its
 * answer: the path made, relative (`delete`: the path removed). `trash`
 * moves a full path to the system's trash, for a delete that asks it.
 */
export async function localChange(root: string, change: FileChange, trash?: (full: string) => Promise<void>): Promise<string> {
  const base = await realpath(root)
  const relative = (full: string) => full.slice(base.length + 1).split(sep).join('/')
  const taken = async (full: string) => {
    if (await exists(full)) throw new Error(`${basename(full)} already exists`)
  }
  switch (change.op) {
    case 'create': {
      const full = await itemInside(root, change.path)
      await taken(full)
      if (change.dir) await mkdir(full)
      else await writeFile(full, '', { flag: 'wx' })
      return relative(full)
    }
    case 'move': {
      const from = await itemInside(root, change.from)
      const to = await itemInside(root, change.to)
      if (from === to) return relative(to)
      if (!(await exists(from))) throw new Error(`${change.from} is gone`)
      if (to.startsWith(from + sep)) throw new Error('a folder cannot go into itself')
      await taken(to)
      await rename(from, to)
      return relative(to)
    }
    case 'copy': {
      const from = await itemInside(root, change.from)
      const folder = await resolveInside(root, change.into)
      if (folder === from || folder.startsWith(from + sep)) throw new Error('a folder cannot be copied into itself')
      const name = await freeName(basename(from), (name) => exists(join(folder, name)))
      const to = join(folder, name)
      await cp(from, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
      return relative(to)
    }
    case 'add': {
      // One plain name, checked as an entry's (not git's folder).
      if (change.name.includes('/')) throw new Error(`not a name: ${change.name}`)
      await itemInside(root, join(relativeInside(change.into), change.name))
      const folder = await resolveInside(root, change.into)
      const to = join(folder, await freeName(change.name, (name) => exists(join(folder, name))))
      await writeFile(to, Buffer.from(change.data, 'base64'), { flag: 'wx' })
      return relative(to)
    }
    case 'delete': {
      const full = await itemInside(root, change.path)
      if (!(await exists(full))) throw new Error(`${change.path} is gone`)
      if (change.trash) {
        if (!trash) throw new Error('no trash here')
        await trash(full)
      } else await rm(full, { recursive: true })
      return relative(full)
    }
    case 'save': {
      const full = await resolveInside(root, change.path)
      const now = await stat(full)
      if (!now.isFile()) throw new Error(`not a file: ${change.path}`)
      if (change.base !== undefined && sha256(await readFile(full)) !== change.base) throw new Error(CHANGED_ON_DISK)
      // In place: the file keeps its mode, owner and links.
      await writeFile(full, Buffer.from(change.data, 'base64'))
      return relativeInside(change.path)
    }
  }
}

/** A save refused: the file is no longer what was edited. As remote-start.py's. */
export const CHANGED_ON_DISK = 'changed on disk'

/** Bytes' SHA-256, in hex. */
export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

/**
 * A file or folder of this machine, outside any project (pasted or dropped
 * on the file tree), copied into the project's folder `into` under a free
 * name, whole (links as links): the path made.
 */
export async function localBring(root: string, into: string, full: string): Promise<string> {
  const base = await realpath(root)
  const name = basename(full)
  await itemInside(root, join(relativeInside(into), name))
  const folder = await resolveInside(root, into)
  const to = join(folder, await freeName(name, (name) => exists(join(folder, name))))
  if (to === full || folder.startsWith(full + sep)) throw new Error('a folder cannot be copied into itself')
  await cp(full, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
  return to.slice(base.length + 1).split(sep).join('/')
}

/**
 * The size of files and folders of this machine (links not followed),
 * counted until it passes `limit`: past it, the count stops there.
 */
export async function sizeUpTo(paths: string[], limit: number): Promise<number> {
  let total = 0
  const walk = async (full: string): Promise<void> => {
    const info = await lstat(full)
    total += info.size
    if (!info.isDirectory()) return
    for (const name of await readdir(full)) {
      if (total > limit) return
      await walk(join(full, name))
    }
  }
  for (const path of paths) if (total <= limit) await walk(path)
  return total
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

/** A file's bytes, unless it is over `limit` (`READ_LIMIT`). */
export async function localBytes(root: string, path: string, limit = READ_LIMIT): Promise<FileBytes> {
  const full = await resolveInside(root, path)
  const file = await open(full, 'r')
  try {
    const { size, isFile } = await file.stat().then((info) => ({ size: info.size, isFile: info.isFile() }))
    if (!isFile) throw new Error(`not a file: ${path}`)
    if (size > limit) return { size }
    return { size, data: (await file.readFile()).toString('base64') }
  } finally {
    await file.close()
  }
}

/** The largest PDF shown (in its own viewer, not read as text): past it, not shown. */
export const PDF_LIMIT = 200 * 1024 * 1024

/** The most files a project's list holds (quick open): a huge tree is cut there. */
export const FILES_LIMIT = 20000
/** Folders a walk skips (out of a repository: no .gitignore to say so). As remote-start.py's. */
export const WALK_SKIPPED = ['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.cache', '.mypy_cache', '.pytest_cache', '.tox']

/**
 * A project's files, relative, for quick open: git's (tracked, and new ones
 * it does not ignore) in a repository; else a walk, `WALK_SKIPPED` left
 * out, links not followed. At most `FILES_LIMIT`. As remote-start.py's
 * `files`.
 */
export async function localFiles(root: string): Promise<string[]> {
  // No --deduplicate (git 2.31+): a conflicted file's stages are told apart here.
  const listed = await localGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
  if (listed !== null) return [...new Set(listed.split('\0').filter(Boolean))].slice(0, FILES_LIMIT)
  const base = await realpath(root)
  const found: string[] = []
  const walk = async (folder: string, prefix: string): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (found.length >= FILES_LIMIT) return
      if (entry.isDirectory()) {
        if (!WALK_SKIPPED.includes(entry.name)) await walk(join(folder, entry.name), `${prefix}${entry.name}/`)
      } else found.push(`${prefix}${entry.name}`)
    }
  }
  await walk(base, '')
  return found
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

/**
 * The folders in a folder of this machine, for the folder picker (as
 * `list` in `scripts/remote-start.py`): `~` is the home, the path comes back
 * resolved (links followed), its folders sorted, links to folders with them.
 */
export async function localFolders(path: string, home: string): Promise<{ path: string; folders: string[] }> {
  const where = path === '~' ? home : path.startsWith('~/') ? join(home, path.slice(2)) : path
  let resolved: string
  let names: string[]
  try {
    resolved = await realpath(where)
    const entries = await readdir(resolved, { withFileTypes: true })
    const dirs = await Promise.all(
      entries.map(async (entry) => {
        if (entry.isDirectory()) return entry.name
        if (!entry.isSymbolicLink()) return undefined
        return (await stat(join(resolved, entry.name)).catch(() => undefined))?.isDirectory() ? entry.name : undefined
      }),
    )
    names = dirs.filter((name): name is string => !!name).sort()
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    throw new Error(`cannot list ${where}: ${code === 'ENOENT' ? 'no such folder' : code === 'ENOTDIR' ? 'not a folder' : code === 'EACCES' ? 'permission denied' : (error as Error).message}`, { cause: error })
  }
  return { path: resolved, folders: names }
}
