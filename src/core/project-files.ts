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
import { createHash, randomUUID } from 'node:crypto'
import { cp, lstat, mkdir, mkdtemp, open, readdir, readFile, realpath, rename, rm, stat, symlink, writeFile, type FileHandle } from 'node:fs/promises'
import type { Stats } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, isAbsolute, join, normalize, resolve, sep } from 'node:path'
import { CHANGED_ON_DISK, WORKTREE, type ChangedFile, type Commit, type CommitInfo, type CommitPage, type CommitRef, type DirEntry, type FileBytes, type FileChange, type GitFile, type GitState } from '../shared'

export { CHANGED_ON_DISK }

export type { DirEntry, FileBytes, FileChange, GitState }

/** Never listed: git's own folder. */
const HIDDEN = ['.git']

/** The largest file read whole (bigger ones say only their size). */
export const READ_LIMIT = 10 * 1024 * 1024

/** The largest file taken in from outside (`add`: a pasted screenshot, a file dropped). */
export const ADD_LIMIT = 32 * 1024 * 1024

/**
 * git's arguments for the state, the same on any host. Submodules are not
 * looked into (`dirty`): git would run there with their own config.
 */
export const GIT_STATUS = ['status', '--porcelain=v2', '--branch', '-z', '--ignored=matching', '--ignore-submodules=dirty']

/** A diff's options: no program of the repository's turns a file to text or draws it, submodules not looked into. */
const DIFF_SAFE = ['--no-color', '--no-ext-diff', '--no-textconv', '--ignore-submodules=dirty']

/** A commit's fields, one unit separator apart (`--decorate=full`: refs by their whole name). */
const COMMIT_FIELDS = '%H%x1f%P%x1f%D%x1f%an%x1f%at%x1f%s'

/**
 * git's arguments for a page of the history: `limit` commits after `skip`,
 * newest first, parents before children never (topological); local
 * branches, tags and HEAD (`all`), else HEAD's line only. One more than
 * `limit` is asked, to know if more follow. Remote branches are labels
 * only, stashes left out (FOUNDATIONAL_DECISIONS.md, 2026-12-12).
 */
export function historyArgs(skip: number, limit: number, all: boolean): string[] {
  return ['log', '-z', '--topo-order', '--decorate=full', `--format=${COMMIT_FIELDS}`, `--skip=${skip}`, `--max-count=${limit + 1}`, ...(all ? ['--branches', '--tags'] : []), 'HEAD', '--']
}

/** A commit's refs, from `%D` with full names: HEAD's mark, branches, remote branches, tags. */
function parseRefs(decorations: string): { refs: CommitRef[]; head: boolean } {
  const refs: CommitRef[] = []
  let head = false
  for (let item of decorations.split(', ')) {
    item = item.trim()
    if (!item) continue
    if (item === 'HEAD') {
      head = true
      continue
    }
    if (item.startsWith('HEAD -> ')) {
      head = true
      item = item.slice('HEAD -> '.length)
    }
    if (item.startsWith('tag: ')) item = item.slice('tag: '.length)
    if (item.startsWith('refs/heads/')) refs.push({ name: item.slice('refs/heads/'.length), kind: 'branch' })
    else if (item.startsWith('refs/remotes/')) {
      // A remote's HEAD only says which branch it follows: not a label.
      if (!item.endsWith('/HEAD')) refs.push({ name: item.slice('refs/remotes/'.length), kind: 'remote' })
    } else if (item.startsWith('refs/tags/')) refs.push({ name: item.slice('refs/tags/'.length), kind: 'tag' })
  }
  return { refs, head }
}

function parseCommit(record: string): Commit | undefined {
  const [hash, parents, decorations, author, time, ...subject] = record.replace(/^\n/, '').split('\x1f')
  if (!hash || !/^[0-9a-f]{40,64}$/.test(hash)) return undefined
  return {
    hash,
    parents: parents ? parents.split(' ').filter(Boolean) : [],
    ...parseRefs(decorations ?? ''),
    author: author ?? '',
    time: Number(time) || 0,
    subject: subject.join('\x1f'),
  }
}

/** `historyArgs`' output, read: at most `limit` commits, and whether more follow. */
export function parseHistory(output: string, limit: number): CommitPage {
  const commits = output.split('\0').flatMap((record) => parseCommit(record) ?? [])
  return { commits: commits.slice(0, limit), more: commits.length > limit }
}

/** git's arguments for one commit, its whole message last. */
export function commitArgs(hash: string): string[] {
  return ['show', '-s', '--decorate=full', `--format=${COMMIT_FIELDS}%x1f%b`, checkedRev(hash, true), '--']
}

/** `commitArgs`' output, read; undefined when it is not a commit. */
export function parseCommitInfo(output: string): CommitInfo | undefined {
  const fields = output.split('\x1f')
  const commit = parseCommit(fields.slice(0, 6).join('\x1f'))
  return commit && { ...commit, body: fields.slice(6).join('\x1f').trim() }
}

/**
 * A side of a comparison as git may be given it: a commit's hash, HEAD, or
 * the files on disk (`WORKTREE`). Anything else is refused: it would reach
 * git's command line.
 */
export function checkedRev(rev: string, commitOnly = false): string {
  if (rev === 'HEAD' || (!commitOnly && rev === WORKTREE) || /^[0-9a-f]{4,64}$/.test(rev)) return rev
  throw new Error(`not a commit: ${rev}`)
}

/**
 * The diff between two states, as git is asked it (`what`: `--numstat`,
 * `--name-status`, or a file's patch). `base` null: nothing (a first
 * commit, shown alone); either side may be the files on disk. Renames are
 * followed.
 */
function compareArgs(base: string | null, compared: string, what: string[], paths: string[] = []): string[] {
  const tail = paths.length ? ['--', ...paths.map(relativeInside)] : ['--']
  if (base === null) return ['show', '--format=', ...DIFF_SAFE, '-M', ...what, checkedRev(compared, true), ...tail]
  checkedRev(base)
  checkedRev(compared)
  if (compared === WORKTREE) return base === WORKTREE ? [] : ['diff', ...DIFF_SAFE, '-M', ...what, base, ...tail]
  if (base === WORKTREE) return ['diff', ...DIFF_SAFE, '-M', '-R', ...what, compared, ...tail]
  return ['diff', ...DIFF_SAFE, '-M', ...what, base, compared, ...tail]
}

/** git's arguments for what changed between two states (`compareArgs`): one for the lines, one for the kinds. */
export function comparisonArgs(base: string | null, compared: string): [string[], string[]] {
  return [compareArgs(base, compared, ['--numstat', '-z']), compareArgs(base, compared, ['--name-status', '-z'])]
}

/** git's arguments for one file's diff between two states (a rename: its old path too). */
export function comparedArgs(base: string | null, compared: string, path: string, from?: string): string[] {
  return compareArgs(base, compared, ['--patch'], from && from !== path ? [from, path] : [path])
}

/**
 * The files changed, from `comparisonArgs`' two outputs (`-z`): each file's
 * kind (name-status) and its lines (numstat; `-` for a binary file).
 */
export function parseComparison(numstat: string, names: string): ChangedFile[] {
  const files: ChangedFile[] = []
  const parts = names.split('\0')
  for (let index = 0; index < parts.length; ) {
    const code = parts[index++]?.trim()
    if (!code) continue
    const letter = code[0] as ChangedFile['status']
    if (letter === 'R' || letter === 'C') {
      const from = parts[index++] ?? ''
      files.push({ path: parts[index++] ?? '', from, status: letter, added: 0, removed: 0 })
    } else files.push({ path: parts[index++] ?? '', status: 'ADMT'.includes(letter) ? letter : 'M', added: 0, removed: 0 })
  }
  const byPath = new Map(files.map((file) => [file.path, file]))
  const counts = numstat.split('\0')
  for (let index = 0; index < counts.length; ) {
    const record = counts[index++]
    if (!record) continue
    const first = record.indexOf('\t')
    const second = record.indexOf('\t', first + 1)
    if (first < 0 || second < 0) continue
    const added = record.slice(0, first)
    const removed = record.slice(first + 1, second)
    const path = record.slice(second + 1)
    // A rename: an empty path, then the old and the new ones.
    const name = path ? path : (index++, counts[index++] ?? '')
    const file = byPath.get(name)
    if (!file) continue
    if (added === '-' || removed === '-') file.binary = true
    else {
      file.added = Number(added) || 0
      file.removed = Number(removed) || 0
    }
  }
  return files
}

/**
 * Config keys copied from a repository's `.git/config` into an isolated
 * `GIT_DIR` shim: only inert format, line-ending, and upstream-tracking keys.
 * Everything executable or path-redirecting (`filter.*`, `diff.*`, `include`,
 * `core.worktree`, `core.fsmonitor`, `core.hooksPath`, …) is dropped, and
 * git never opens the repository's own `.git/config`. As `safe_git_config`
 * in `scripts/remote-start.py`.
 */
const SAFE_GIT_KEYS: Record<string, Set<string>> = {
  core: new Set([
    'repositoryformatversion',
    'filemode',
    'ignorecase',
    'precomposeunicode',
    'autocrlf',
    'safecrlf',
    'eol',
    'symlinks',
    'quotepath',
    'longpaths',
    'protecthfs',
    'protectntfs',
  ]),
  extensions: new Set(['objectformat', 'preciousobjects', 'relativeworktrees', 'refstorage']),
  branch: new Set(['remote', 'merge']),
  remote: new Set(['fetch']),
}

/** Filters a repository's `.git/config` down to `SAFE_GIT_KEYS` only, forcing `core.bare = false`. */
export function safeGitConfig(raw: string): string {
  const out: string[] = []
  let section = ''
  let header = ''
  let emittedHeader = false
  let continued = false
  for (const line of raw.split(/\r?\n/)) {
    if (continued) {
      continued = line.endsWith('\\')
      continue
    }
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) continue
    if (trimmed.startsWith('[')) {
      const match = /^\[([a-zA-Z0-9-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\]/.exec(trimmed)
      if (!match) {
        section = ''
        header = ''
        continue
      }
      section = match[1]!.toLowerCase()
      const sub = match[2]
      if ((section === 'branch' || section === 'remote') && sub === undefined) {
        section = ''
        header = ''
        continue
      }
      header = sub !== undefined ? `[${section} "${sub}"]` : `[${section}]`
      emittedHeader = false
      continue
    }
    if (line.endsWith('\\')) {
      continued = true
      continue
    }
    if (!section || line.includes('\0')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim().toLowerCase()
    if (!SAFE_GIT_KEYS[section]?.has(key)) continue
    if (!emittedHeader) {
      out.push(header)
      emittedHeader = true
    }
    out.push(`\t${key} = ${trimmed.slice(eq + 1).trim()}`)
  }
  out.push('[core]', '\tbare = false')
  return out.join('\n') + '\n'
}

/** Static defense-in-depth options passed to host `git` alongside the isolated `GIT_DIR` shim. */
const GIT_SETTINGS = [
  '--no-pager',
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'protocol.allow=never',
  '-c',
  'log.showSignature=false',
  '-c',
  'diff.external=',
]

/** How long a host `git` call may run before being killed (ms). */
const GIT_TIMEOUT = 15_000
/** Maximum size read from `.git/config` or `.git/HEAD` (bytes). */
const GIT_CONFIG_LIMIT = 256 * 1024
const GIT_HEAD_LIMIT = 4096
/** Entries linked from the repository's git dir into the clean `GIT_DIR` shim (never `config`, `hooks`, or `info/attributes`). */
const GIT_COMMON_LINKS = ['objects', 'refs', 'packed-refs', 'shallow'] as const
const GIT_WORKTREE_LINKS = ['index', 'logs', 'ORIG_HEAD', 'FETCH_HEAD', 'MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'BISECT_LOG', 'rebase-merge', 'rebase-apply', 'sequencer'] as const

/**
 * git's environment: no lock taken, nothing fetched (a partial clone), no
 * prompt; and no transport allowed at all (`GIT_ALLOW_PROTOCOL` empty wins
 * over any `protocol.<name>.allow` the repository sets, such as `ext::`,
 * which runs a command, on a git too old for `GIT_NO_LAZY_FETCH`).
 */
const GIT_ENV = { GIT_OPTIONAL_LOCKS: '0', GIT_NO_LAZY_FETCH: '1', GIT_TERMINAL_PROMPT: '0', GIT_ALLOW_PROTOCOL: '' }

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

/**
 * `path` in `root`, links resolved; throws when it ends up outside, or,
 * `writing`, in git's folder.
 */
async function resolveInside(root: string, path: string, writing = false): Promise<string> {
  const base = await realpath(root)
  const full = await realpath(join(base, relativeInside(path)))
  if (full !== base && !full.startsWith(base + sep)) throw new Error(`outside the project: ${path}`)
  if (writing && full !== base) leftAlone(full.slice(base.length + 1))
  return full
}

/** Throws when a relative path is or goes through git's folder (any of them: a nested repository's too). */
function leftAlone(relative: string): void {
  const hidden = relative.split(sep).find((part) => HIDDEN.includes(part))
  if (hidden) throw new Error(`${hidden} is left alone`)
}

/**
 * An entry of the project, its folder's links resolved but not its own name
 * (a link is moved, copied or deleted as a link). Its name is one plain
 * name; neither it nor its folder is in git's folder; throws when its folder
 * leaves the project.
 */
async function itemInside(root: string, path: string): Promise<string> {
  const clean = relativeInside(path)
  const name = basename(clean)
  if (!clean || name === '.' || name === '..') throw new Error(`not an entry of the project: ${path}`)
  leftAlone(clean)
  return join(await resolveInside(root, dirname(clean), true), name)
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
      const folder = await resolveInside(root, change.into, true)
      if (folder === from || folder.startsWith(from + sep)) throw new Error('a folder cannot be copied into itself')
      const name = await freeName(basename(from), (name) => exists(join(folder, name)))
      const to = join(folder, name)
      await cp(from, to, { recursive: true, errorOnExist: true, force: false, verbatimSymlinks: true })
      return relative(to)
    }
    case 'add': {
      // One plain name, checked as an entry's (not git's folder).
      if (change.name === '' || change.name === '.' || change.name === '..' || change.name.includes('/'))
        throw new Error(`not a name: ${change.name}`)
      await itemInside(root, join(relativeInside(change.into), change.name))
      const folder = await resolveInside(root, change.into, true)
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
      const full = await resolveInside(root, change.path, true)
      const now = await stat(full)
      if (!now.isFile()) throw new Error(`not a file: ${change.path}`)
      if (change.base !== undefined && sha256(await readFile(full)) !== change.base) throw new Error(CHANGED_ON_DISK)
      await saveFile(full, Buffer.from(change.data, 'base64'), now)
      return relativeInside(change.path)
    }
  }
}

/**
 * Writes `bytes` as the file `full` (links already resolved: the file they
 * lead to), all or nothing: a file beside it, with its mode and owner,
 * synced, then renamed over it, so a write that fails midway (disk full,
 * the app killed) leaves the old file whole. Where that would change the
 * file (more than one name: hard links; an owner this user cannot give;
 * a folder it cannot write in), in place, as before. As remote-start.py's
 * `save_file`.
 */
export async function saveFile(full: string, bytes: Uint8Array, was: Stats): Promise<void> {
  const inPlace = () => writeFile(full, bytes)
  if (was.nlink > 1) return inPlace()
  const temporary = join(dirname(full), `.${basename(full)}.${randomUUID().slice(0, 8)}.saving`)
  const mode = was.mode & 0o7777
  let handle: FileHandle
  try {
    handle = await open(temporary, 'wx', mode)
  } catch {
    return inPlace()
  }
  try {
    const made = await handle.stat()
    if (made.uid !== was.uid || made.gid !== was.gid) {
      const owned = await handle.chown(was.uid, was.gid).then(() => true, () => false)
      if (!owned) {
        await handle.close()
        await rm(temporary, { force: true })
        return inPlace()
      }
    }
    await handle.writeFile(bytes)
    // Its mode as the file's (the umask cut the one given at open).
    await handle.chmod(mode)
    await handle.sync()
    await handle.close()
    await rename(temporary, full)
  } catch (error) {
    await handle.close().catch(() => undefined)
    await rm(temporary, { force: true })
    throw error
  }
}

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
  const folder = await resolveInside(root, into, true)
  const source = await realpath(full).catch(() => full)
  if (folder === source || folder.startsWith(source + sep)) throw new Error('a folder cannot be copied into itself')
  const to = join(folder, await freeName(name, (name) => exists(join(folder, name))))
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
  // A plain file first: opening a FIFO waits for a writer, for good (remote-start.py checks the same).
  if (!(await stat(full)).isFile()) throw new Error(`not a file: ${path}`)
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
/** Folders a walk skips (out of a repository: no .gitignore to say so); sent to remote-start.py with the request. */
export const WALK_SKIPPED = ['.git', 'node_modules', '__pycache__', '.venv', 'venv', '.cache', '.mypy_cache', '.pytest_cache', '.tox']

/**
 * A project's files, relative, for quick open: git's (tracked, and new ones
 * it does not ignore) in a repository; else a walk, `WALK_SKIPPED` left
 * out, links not followed. At most `FILES_LIMIT`. As remote-start.py's
 * `files`.
 */
export async function localFiles(root: string, env: NodeJS.ProcessEnv = process.env): Promise<string[]> {
  const listed = await localGit(root, GIT_FILES, env)
  return listed !== null ? gitFiles(listed) : localWalk(root)
}

/** git's arguments for a project's files: tracked, and new ones it does not ignore. */
// No --deduplicate (git 2.31+): a conflicted file's stages are told apart in `gitFiles`.
const GIT_FILES = ['ls-files', '-z', '--cached', '--others', '--exclude-standard']

/** `GIT_FILES`' output, read: each file once, at most `FILES_LIMIT`. */
function gitFiles(listed: string): string[] {
  return [...new Set(listed.split('\0').filter(Boolean))].slice(0, FILES_LIMIT)
}

/** A project's files by a walk (no git): `WALK_SKIPPED` left out, links not followed, at most `FILES_LIMIT`. */
async function localWalk(root: string): Promise<string[]> {
  const base = await realpath(root)
  const found: string[] = []
  // As Python's `os.walk` (remote-start.py): a folder's files first, then its folders, each sorted by
  // code point; a link to a folder is neither listed nor followed.
  const walk = async (folder: string, prefix: string): Promise<void> => {
    const entries = await readdir(folder, { withFileTypes: true }).catch(() => [])
    const byPoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
    const folders: string[] = []
    const names: string[] = []
    for (const entry of entries) {
      if (entry.isDirectory()) folders.push(entry.name)
      else if (!entry.isSymbolicLink() || !(await stat(join(folder, entry.name)).catch(() => undefined))?.isDirectory()) names.push(entry.name)
    }
    for (const name of names.sort(byPoint)) {
      if (found.length >= FILES_LIMIT) return
      found.push(`${prefix}${name}`)
    }
    for (const name of folders.filter((one) => !WALK_SKIPPED.includes(one)).sort(byPoint)) {
      if (found.length >= FILES_LIMIT) return
      await walk(join(folder, name), `${prefix}${name}/`)
    }
  }
  await walk(base, '')
  return found
}

/** Reads a small regular (non-symlink) file, returning undefined if absent, linked, or oversized. */
async function readSmallFile(path: string, limit: number): Promise<string | undefined> {
  const info = await lstat(path).catch(() => undefined)
  if (!info || !info.isFile() || info.size > limit) return undefined
  return readFile(path, 'utf8').catch(() => undefined)
}

interface DiscoveredRepo {
  workTree: string
  gitDir: string
  commonDir: string
}

/**
 * Discovers the git repository containing `base` without running `git`:
 * refuses symlinked `.git` entries and untrusted `gitdir:` pointers (allowing
 * a `.git` file only when its target stays inside `dir` or proves bidirectional
 * worktree linkage via `<target>/gitdir`).
 */
async function discoverRepo(base: string): Promise<DiscoveredRepo | null> {
  let dir = base
  while (true) {
    const dotGit = join(dir, '.git')
    const info = await lstat(dotGit).catch(() => undefined)
    if (info) {
      if (info.isSymbolicLink()) return null
      if (info.isDirectory()) return { workTree: dir, gitDir: dotGit, commonDir: dotGit }
      if (!info.isFile()) return null
      const text = await readSmallFile(dotGit, GIT_HEAD_LIMIT)
      const match = text && /^gitdir:\s*(.+?)\r?\n?$/.exec(text)
      if (!match) return null
      const target = await realpath(isAbsolute(match[1]!) ? match[1]! : resolve(dir, match[1]!)).catch(() => undefined)
      if (!target) return null
      const targetInfo = await lstat(target).catch(() => undefined)
      if (!targetInfo?.isDirectory()) return null
      const insideProject = target === dir || target.startsWith(dir + sep)
      let validWorktree = false
      if (!insideProject) {
        const back = await readSmallFile(join(target, 'gitdir'), GIT_HEAD_LIMIT)
        if (back) {
          const backPath = back.trim()
          const resolvedBack = await realpath(isAbsolute(backPath) ? backPath : resolve(target, backPath)).catch(() => undefined)
          validWorktree = resolvedBack === dotGit
        }
      }
      if (!insideProject && !validWorktree) return null
      let commonDir = target
      const common = await readSmallFile(join(target, 'commondir'), GIT_HEAD_LIMIT)
      if (common) {
        const commonPath = common.trim()
        const resolvedCommon = await realpath(isAbsolute(commonPath) ? commonPath : resolve(target, commonPath)).catch(() => undefined)
        if (!resolvedCommon) return null
        commonDir = resolvedCommon
      }
      return { workTree: dir, gitDir: target, commonDir }
    }
    const parent = dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

/** Links `sourceDir/name` into `destDir/name`, skipping symlinks that escape `sourceDir`. */
async function safeLink(sourceDir: string, destDir: string, name: string): Promise<void> {
  const src = join(sourceDir, name)
  const info = await lstat(src).catch(() => undefined)
  if (!info) return
  if (info.isSymbolicLink()) {
    const real = await realpath(src).catch(() => undefined)
    if (!real || (real !== sourceDir && !real.startsWith(sourceDir + sep))) return
  }
  await symlink(src, join(destDir, name)).catch(() => {})
}

/** Builds a temporary clean `GIT_DIR` shim whose `config` holds only allowlisted keys. */
async function buildGitShim(repo: DiscoveredRepo): Promise<string | null> {
  const head = await readSmallFile(join(repo.gitDir, 'HEAD'), GIT_HEAD_LIMIT)
  if (head === undefined) return null
  const rawConfig = (await readSmallFile(join(repo.commonDir, 'config'), GIT_CONFIG_LIMIT)) ?? ''
  const shim = await mkdtemp(join(tmpdir(), 'mokaccino-git-'))
  try {
    await writeFile(join(shim, 'HEAD'), head, { mode: 0o600 })
    await writeFile(join(shim, 'config'), safeGitConfig(rawConfig), { mode: 0o600 })
    for (const name of GIT_COMMON_LINKS) await safeLink(repo.commonDir, shim, name)
    for (const name of GIT_WORKTREE_LINKS) await safeLink(repo.gitDir, shim, name)
    const excludeInfo = await lstat(join(repo.commonDir, 'info', 'exclude')).catch(() => undefined)
    if (excludeInfo?.isFile()) {
      await mkdir(join(shim, 'info'), { mode: 0o700 })
      await symlink(join(repo.commonDir, 'info', 'exclude'), join(shim, 'info', 'exclude')).catch(() => {})
    }
    return shim
  } catch {
    await rm(shim, { recursive: true, force: true }).catch(() => {})
    return null
  }
}

/** git, as it is, in `cwd` with an isolated `GIT_DIR` shim and pinned `GIT_WORK_TREE`: output and exit code, or null. */
function runGit(
  cwd: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): Promise<{ out: string; code: number | null } | null> {
  return new Promise((resolveDone) => {
    const child = spawn('git', ['-C', cwd, ...args], {
      stdio: ['ignore', 'pipe', 'ignore'],
      env,
    })
    let finished = false
    const done = (result: { out: string; code: number | null } | null) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      resolveDone(result)
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      done(null)
    }, GIT_TIMEOUT)
    timer.unref()
    const chunks: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => done(null))
    child.on('close', (code) => done({ out: Buffer.concat(chunks).toString('utf8'), code }))
  })
}

/**
 * Runs git in `root` against a clean, TOCTOU-free `GIT_DIR` shim with a pinned
 * `GIT_WORK_TREE`: git never opens the repository's `.git/config`, hooks, or
 * `info/attributes`. Returns null when not a valid repository, git is missing,
 * or the command fails.
 */
export async function localGit(
  root: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | null> {
  const base = await realpath(root).catch(() => undefined)
  if (!base) return null
  const repo = await discoverRepo(base)
  if (!repo) return null
  const shim = await buildGitShim(repo)
  if (!shim) return null
  try {
    const done = await runGit(base, [...GIT_SETTINGS, ...args], {
      ...env,
      ...GIT_ENV,
      GIT_DIR: shim,
      GIT_WORK_TREE: repo.workTree,
    })
    return done?.code === 0 ? done.out : null
  } finally {
    await rm(shim, { recursive: true, force: true }).catch(() => {})
  }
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
