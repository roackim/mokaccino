/**
 * A TOML file's top-level keys changed in place: each value replaced where
 * it stands, comments and the rest of the text kept. A sandbox saved alone (a copy) is written
 * so: the user's file (gpu.toml, mostly commented flags) keeps its comments
 * when one key changes. Pure.
 */
import { parse, stringify } from 'smol-toml'

/** A key as a bare top-level key: what this patches (a quoted or dotted one is left to a whole write). */
const BARE_KEY = /^([A-Za-z0-9_-]+)\s*=\s*/

/** Where a value starting at `at` ends (after it); -1 when it does not read. */
function valueEnd(text: string, at: number): number {
  if (text.startsWith('"""', at)) {
    for (let index = at + 3; index < text.length; index++) {
      if (text[index] === '\\') index++
      else if (text.startsWith('"""', index)) {
        let end = index + 3
        // Up to two quotes may close the string itself (`""""a""""`).
        while (text[end] === '"' && end < index + 5) end++
        return end
      }
    }
    return -1
  }
  if (text.startsWith("'''", at)) {
    const close = text.indexOf("'''", at + 3)
    if (close < 0) return -1
    let end = close + 3
    while (text[end] === "'" && end < close + 5) end++
    return end
  }
  const first = text[at]
  if (first === '"') {
    for (let index = at + 1; index < text.length && text[index] !== '\n'; index++) {
      if (text[index] === '\\') index++
      else if (text[index] === '"') return index + 1
    }
    return -1
  }
  if (first === "'") {
    const close = text.indexOf("'", at + 1)
    return close < 0 || text.slice(at, close).includes('\n') ? -1 : close + 1
  }
  if (first === '[' || first === '{') {
    const close = first === '[' ? ']' : '}'
    let index = at + 1
    while (index < text.length) {
      const char = text[index]!
      if (char === close) return index + 1
      if (/[\s,=]/.test(char)) index++
      else if (char === '#') {
        const line = text.indexOf('\n', index)
        if (line < 0) return -1
        index = line + 1
      } else if (char === '"' || char === "'" || char === '[' || char === '{') {
        const end = valueEnd(text, index)
        if (end < 0) return -1
        index = end
      } else {
        while (index < text.length && !/[\s,=#\]}]/.test(text[index]!)) index++
      }
    }
    return -1
  }
  let index = at
  while (index < text.length && !/[\s#,\]}]/.test(text[index]!)) index++
  return index > at ? index : -1
}

/** Where each bare top-level key's line starts, its value starts and ends; undefined when a top-level line does not read. */
function topLevelKeys(text: string): Map<string, { line: number; start: number; end: number }> | undefined {
  const keys = new Map<string, { line: number; start: number; end: number }>()
  let at = 0
  while (at < text.length) {
    const lineEnd = text.indexOf('\n', at) < 0 ? text.length : text.indexOf('\n', at)
    const line = text.slice(at, lineEnd)
    const trimmed = line.trimStart()
    // A table starts: the top-level keys are all above it.
    if (trimmed.startsWith('[')) break
    if (!trimmed || trimmed.startsWith('#')) {
      at = lineEnd + 1
      continue
    }
    const key = BARE_KEY.exec(trimmed)
    if (!key) return undefined
    const start = at + (line.length - trimmed.length) + key[0].length
    const end = valueEnd(text, start)
    if (end < 0) return undefined
    keys.set(key[1]!, { line: at, start, end })
    const next = text.indexOf('\n', end)
    at = next < 0 ? text.length : next + 1
  }
  return keys
}

/**
 * A value as TOML. A list of strings of more than three, one flag a line
 * with its values after it (`"-v", "/data:/data:ro",`), as run_args are
 * written by hand.
 */
export function tomlValue(value: unknown): string {
  const one = stringify({ v: value }).trim()
  const plain = one.slice(one.indexOf('=') + 1).trim()
  if (!Array.isArray(value) || value.length <= 3 || !value.every((item) => typeof item === 'string')) return plain
  const lines: string[][] = []
  for (const item of value as string[]) {
    if (!lines.length || item.startsWith('-')) lines.push([])
    lines.at(-1)!.push(stringify({ v: item }).trim().slice(4))
  }
  return `[\n${lines.map((line) => `  ${line.join(', ')},`).join('\n')}\n]`
}

/** JSON with the keys sorted at every level: two values compared whatever their keys' order. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : inner,
  )

/**
 * `text` with its top-level keys set to `data`'s: a changed value replaced
 * where it stands, a new key added after the last top-level one, a key gone
 * from `data` removed (its line). Undefined when that cannot be done in
 * place (a key in a table, a line that does not read, a result that does
 * not read back as `data`): the caller writes the file anew.
 */
export function patchToml(text: string, data: Record<string, unknown>): string | undefined {
  let before: Record<string, unknown>
  try {
    before = parse(text) as Record<string, unknown>
  } catch {
    return undefined
  }
  const keys = topLevelKeys(text)
  if (!keys) return undefined
  const changed = [...new Set([...Object.keys(before), ...Object.keys(data)])].filter(
    (key) => canonical(before[key]) !== canonical(data[key]),
  )
  if (!changed.length) return text
  // A key not where this can reach (a table, a dotted or quoted key): written anew.
  if (changed.some((key) => key in before && !keys.has(key))) return undefined
  // From the end, so the places above stay right.
  const edits: { from: number; to: number; insert: string }[] = []
  const added: string[] = []
  for (const key of changed) {
    const place = keys.get(key)
    if (!(key in data)) {
      if (!place) continue
      const lineEnd = text.indexOf('\n', place.end)
      edits.push({ from: place.line, to: lineEnd < 0 ? text.length : lineEnd + 1, insert: '' })
    } else if (place) edits.push({ from: place.start, to: place.end, insert: tomlValue(data[key]) })
    else added.push(`${key} = ${tomlValue(data[key])}\n`)
  }
  let patched = text
  for (const edit of edits.sort((a, b) => b.from - a.from)) patched = patched.slice(0, edit.from) + edit.insert + patched.slice(edit.to)
  if (added.length) {
    // After the last top-level key (before the first table), else at the end.
    const after = [...(topLevelKeys(patched)?.values() ?? [])].reduce((last, one) => Math.max(last, one.end), -1)
    const lineEnd = after < 0 ? -1 : patched.indexOf('\n', after)
    const at = after < 0 ? (/^\s*\[/m.exec(patched)?.index ?? patched.length) : lineEnd < 0 ? patched.length : lineEnd + 1
    const lead = at > 0 && patched[at - 1] !== '\n' ? '\n' : ''
    patched = patched.slice(0, at) + lead + added.join('') + patched.slice(at)
  }
  try {
    return canonical(parse(patched)) === canonical(data) ? patched : undefined
  } catch {
    return undefined
  }
}
