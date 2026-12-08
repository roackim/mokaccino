/**
 * Views: what the user opens beside the chat (workspace.todo, phase 1),
 * kept per session as tabs: a file, a file against the last commit, a
 * session's edits of a file.
 */

export interface FileViewSpec {
  kind: 'file'
  /** Relative to the project. */
  path: string
}

/** A file against the last commit (git). */
export interface DiffViewSpec {
  kind: 'diff'
  path: string
}

/** What this session's edits did to a file, one diff per edit. */
export interface EditsViewSpec {
  kind: 'edits'
  path: string
}

export type View = FileViewSpec | DiffViewSpec | EditsViewSpec

/** A session's open views, and the one on screen. */
export interface SessionViews {
  open: View[]
  active?: string
}

export const viewId = (view: View): string => `${view.kind}:${view.path}`

export const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1)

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

/** An edit or write of the session, as the Changes panel and the edits view need it. */
export interface SessionEdit {
  /** The tool call's id: its line in the chat is `call-<id>`. */
  call: string
  name: string
  diff: string
  /** A `write`'s content: what it wrote whole (moka gives a write no diff). */
  content?: string
}

/**
 * The files the session's tools changed (`edit`, `write`; done, not
 * failed), relative to the project, each with its edits in order.
 */
export function sessionEdits(
  items: readonly { kind: string; parts?: readonly unknown[] }[],
  project: string,
): Map<string, SessionEdit[]> {
  const edits = new Map<string, SessionEdit[]>()
  for (const item of items) {
    if (item.kind !== 'assistant') continue
    for (const part of (item.parts ?? []) as { kind: string; name?: string; args?: string; outcome?: string | null; id?: string; diff?: string }[]) {
      if (part.kind !== 'tool' || (part.name !== 'edit' && part.name !== 'write') || part.outcome !== 'completed') continue
      let path: unknown
      let content: unknown
      try {
        ;({ path, content } = JSON.parse(part.args ?? '') as { path?: unknown; content?: unknown })
      } catch {
        continue
      }
      if (typeof path !== 'string' || !path) continue
      const relative = projectRelative(path, project)
      if (relative === undefined) continue
      const list = edits.get(relative) ?? []
      list.push({
        call: part.id ?? '',
        name: part.name,
        diff: part.diff ?? '',
        ...(typeof content === 'string' ? { content } : {}),
      })
      edits.set(relative, list)
    }
  }
  return edits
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
