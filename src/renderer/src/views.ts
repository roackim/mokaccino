/**
 * What a tab shows of a file: its shape, its language, its size; paths the
 * agent writes, made the project's (the tabs themselves: layout.ts).
 */

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)
/** A folder's name, as the sidebar shows a project: its last part, a trailing `/` ignored (`/` itself kept). */
export const folderName = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? path

/** What a file is shown as, from its name. */
export type FileShape = 'image' | 'markdown' | 'pdf' | 'text'

const IMAGES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  svg: 'image/svg+xml',
}

const extension = (path: string): string => {
  const name = baseName(path)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export function fileShape(path: string): FileShape {
  const ext = extension(path)
  if (ext in IMAGES) return 'image'
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx') return 'markdown'
  if (ext === 'pdf') return 'pdf'
  return 'text'
}

export const imageType = (path: string): string => IMAGES[extension(path)] ?? 'application/octet-stream'

/** Names Shiki knows by the whole file name, not its extension. */
const NAMED: Record<string, string> = {
  dockerfile: 'dockerfile',
  containerfile: 'dockerfile',
  makefile: 'makefile',
  'cmakelists.txt': 'cmake',
  '.gitignore': 'gitignore',
  '.bashrc': 'bash',
  '.zshrc': 'zsh',
  '.profile': 'bash',
}

/** The language a code block is highlighted in: Shiki takes most extensions as aliases. */
export function languageOf(path: string): string {
  const name = baseName(path).toLowerCase()
  if (NAMED[name]) return NAMED[name]
  if (name.endsWith('.containerfile') || name.endsWith('.dockerfile')) return 'dockerfile'
  return extension(path) || 'text'
}

/** Bytes as people read them: 12 B, 3.4 KB, 12 MB. */
export function sizeText(size: number): string {
  if (size < 1024) return `${size} B`
  const units = ['KB', 'MB', 'GB']
  let value = size / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`
}

/** A file's text, or null when it is not UTF-8 text (a NUL byte, an invalid sequence). */
export function decodeText(base64: string): string | null {
  const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
  if (bytes.subarray(0, 8000).includes(0)) return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

/** `path` relative to the project (`./` and the project's own prefix taken off); undefined when it is elsewhere. */
export function projectRelative(path: string, project: string): string | undefined {
  const root = project.replace(/\/+$/, '')
  if (path.startsWith('/')) return path.startsWith(`${root}/`) ? path.slice(root.length + 1) : undefined
  const clean = path.replace(/^(\.\/)+/, '')
  return clean.startsWith('../') ? undefined : clean
}

/** A new file's whole text as a unified diff: every line added. */
export function addedDiff(path: string, text: string): string {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  return `--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join('\n')}\n`
}

/** One row of a diff drawn as code: a line kept, added or removed, or a gap between hunks. */
export interface DiffRow {
  kind: 'same' | 'add' | 'del' | 'gap'
  /** Its number in the old file (kept and removed lines). */
  old?: number
  /** Its number in the new file (kept and added lines). */
  new?: number
  text: string
}

/** Lines added and removed across all hunks of a unified diff. */
export function diffStats(diff: string): { added: number; removed: number } {
  let added = 0
  let removed = 0
  let inHunk = false
  for (const line of diff.split('\n')) {
    if (/^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/.test(line)) {
      inHunk = true
    } else if (!inHunk) {
      continue
    } else if (line.startsWith('+')) {
      added++
    } else if (line.startsWith('-')) {
      removed++
    } else if (!line.startsWith(' ') && !line.startsWith('\\')) {
      inHunk = false
    }
  }
  return { added, removed }
}

/** git's unified diff of one file as rows; headers dropped, a gap row between hunks. */
export function diffRows(diff: string): DiffRow[] {
  const rows: DiffRow[] = []
  let old = 0
  let now = 0
  let inHunk = false
  for (const line of diff.split('\n')) {
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line)
    if (hunk) {
      if (inHunk) rows.push({ kind: 'gap', text: '' })
      old = Number(hunk[1])
      now = Number(hunk[2])
      inHunk = true
      continue
    }
    if (!inHunk || line.startsWith('\\')) continue
    const mark = line[0]
    const text = line.slice(1)
    if (mark === '+') rows.push({ kind: 'add', new: now++, text })
    else if (mark === '-') rows.push({ kind: 'del', old: old++, text })
    else if (mark === ' ') rows.push({ kind: 'same', old: old++, new: now++, text })
  }
  return rows
}
