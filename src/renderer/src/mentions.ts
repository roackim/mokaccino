/**
 * `@path` mentions in the input, as moka's TUI has them: `@` opens a picker
 * of the project's files; the path goes in as `@path` (`@'path'` when it has
 * spaces); on send, each mention becomes the plain path (moka's `unmention`).
 */

/** The mention being typed at `cursor`: where its `@` is and what follows it. Null when none. */
export function mentionAt(text: string, cursor: number): { start: number; query: string } | null {
  const before = text.slice(0, cursor)
  const match = /(?:^|\s)@(\S*)$/.exec(before)
  if (!match) return null
  const query = match[1]!
  // A quoted mention is written by hand: no picker.
  if (query.startsWith("'") || query.startsWith('"')) return null
  return { start: cursor - query.length - 1, query }
}

/**
 * Puts `path` in place of the mention at `start` (up to the end of its word):
 * a file gets a space after it; a folder does not, so its files can follow.
 */
export function insertMention(text: string, start: number, cursor: number, path: string) {
  let end = cursor
  while (end < text.length && !/\s/.test(text[end]!)) end++
  const folder = path.endsWith('/')
  const written = /\s/.test(path) ? `@'${path}'` : `@${path}`
  // After a file the cursor goes past a space (added, unless one is already there).
  const after = folder || text.slice(end).startsWith(' ') ? text.slice(end) : ` ${text.slice(end)}`
  const cursorAt = start + written.length + (folder ? 0 : 1)
  return { text: text.slice(0, start) + written + after, cursor: cursorAt }
}

/** The MIME type of a project path dragged from the Files panel (a folder ends with `/`). */
export const PATH_DRAG = 'application/x-mokaccino-path'

/** `@path` put at `cursor` (a dropped file): a space before it when needed, one after a file. */
export function dropMention(text: string, cursor: number, path: string): { text: string; cursor: number } {
  const before = text.slice(0, cursor)
  const after = text.slice(cursor)
  const written = (before && !/\s$/.test(before) ? ' ' : '') + (/\s/.test(path) ? `@'${path}'` : `@${path}`)
  const gap = path.endsWith('/') || after.startsWith(' ') ? '' : ' '
  return { text: before + written + gap + after, cursor: before.length + written.length + gap.length }
}

// moka's MENTION_RE: `@'quoted path'`, `@"quoted path"` or `@plain\ path` (trailing punctuation is not part of it).
const MENTION = /(?<!\S)@(?:'([^']+)'|"([^"]+)"|((?:\\ |\S)+?)(?=[.,;:!?)]*(?:\s|$)))/g

/** The text as moka gets it: each `@path` made the plain path. */
export function unmention(text: string): string {
  return text.replace(MENTION, (mention) => mention.slice(1))
}

/**
 * The paths matching `query`, best first, at most `limit`. A match takes the
 * query's characters in order; it ranks higher when they run together, start
 * words, or fall in the file name. With no query: the top level first,
 * folders before files.
 */
export function rank(paths: string[], query: string, limit = 50): string[] {
  if (!query) {
    return [...paths]
      .sort((a, b) => depth(a) - depth(b) || folderFirst(a, b) || a.localeCompare(b))
      .slice(0, limit)
  }
  const scored: [string, number][] = []
  for (const path of paths) {
    if (path === query) continue
    const value = score(path, query)
    if (value !== null) scored.push([path, value])
  }
  return scored
    .sort(([a, x], [b, y]) => y - x || depth(a) - depth(b) || a.length - b.length || a.localeCompare(b))
    .slice(0, limit)
    .map(([path]) => path)
}

function depth(path: string): number {
  return path.replace(/\/$/, '').split('/').length
}

function folderFirst(a: string, b: string): number {
  return Number(b.endsWith('/')) - Number(a.endsWith('/'))
}

/** How well `path` matches `query` (case ignored), or null when it does not. */
function score(path: string, query: string): number | null {
  const haystack = path.toLowerCase()
  const needle = query.toLowerCase()
  const name = haystack.replace(/\/$/, '').lastIndexOf('/') + 1
  // Inside a folder typed out (`src/` or `src/ma`): its own entries first, the nearest above.
  if (needle.includes('/') && haystack.startsWith(needle)) return 2000 - depth(path) * 10 - path.length * 0.01
  // A name that starts with the query beats any scattered match.
  if (haystack.slice(name).startsWith(needle)) return 1000 - path.length
  let total = 0
  let from = 0
  let last = -2
  for (const char of needle) {
    const at = haystack.indexOf(char, from)
    if (at < 0) return null
    total += 1
    if (at === last + 1) total += 5
    if (at === 0 || '/._- '.includes(haystack[at - 1]!)) total += 8
    if (at >= name) total += 2
    last = at
    from = at + 1
  }
  return total - path.length * 0.01
}
