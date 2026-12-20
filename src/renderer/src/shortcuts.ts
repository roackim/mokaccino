/**
 * The window's keyboard shortcuts, as a table: each its keys and what it
 * does. Keys are written `Ctrl+B`, `Ctrl+Shift+O`; `Any` lets Shift be
 * either (`Ctrl+Any+Tab`, the run then reads it); a key in brackets is
 * by its place, not its letter (`Ctrl+[Backslash]`: where \ is on a US
 * keyboard, as VS Code). Letters match either case.
 */
/** What a shortcut reads of a key event (a `KeyboardEvent`; plain data in the tests). */
export interface KeyPress {
  key: string
  code: string
  ctrlKey: boolean
  shiftKey: boolean
  altKey?: boolean
  metaKey?: boolean
  defaultPrevented?: boolean
  /** Where it was pressed (an element). */
  target?: unknown
  preventDefault: () => void
}

export interface Shortcut {
  keys: string | string[]
  /** What it does; `false`: not taken here (the key goes on as if unbound). */
  run: (event: KeyPress) => void | false
}

/** Whether `event` is `keys` (one way of writing it). */
export function pressed(event: KeyPress, keys: string): boolean {
  const parts = keys.split('+')
  const key = parts.pop()!
  const ctrl = parts.includes('Ctrl')
  const shift = parts.includes('Shift')
  const alt = parts.includes('Alt')
  const meta = parts.includes('Meta')
  const any = parts.includes('Any')
  if (event.ctrlKey !== ctrl) return false
  if (Boolean(event.altKey) !== alt) return false
  if (Boolean(event.metaKey) !== meta) return false
  if (!any && event.shiftKey !== shift) return false
  if (key.startsWith('[') && key.endsWith(']')) return event.code === key.slice(1, -1)
  return event.key.toLowerCase() === key.toLowerCase()
}

/** The first shortcut that takes `event`: run, its default prevented. True when one took it. */
export function runShortcuts(event: KeyPress, table: Shortcut[]): boolean {
  for (const shortcut of table) {
    if (event.defaultPrevented) return false
    const keys = Array.isArray(shortcut.keys) ? shortcut.keys : [shortcut.keys]
    if (!keys.some((one) => pressed(event, one))) continue
    if (shortcut.run(event) === false) continue
    event.preventDefault()
    return true
  }
  return false
}
