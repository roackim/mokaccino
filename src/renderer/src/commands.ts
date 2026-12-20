/**
 * The command palette's commands (Ctrl+P): each its group and words, its
 * keys when it has a shortcut (shown, not bound here: the shortcuts table
 * binds them), when it can run, and what it does. Found by a few letters,
 * word by word.
 */

export interface Command {
  id: string
  /** Its kind, before its label: "Panel", "Session", "Settings"… */
  group: string
  label: string
  /** Other words it is found by ("tutorial" for the tour). */
  also?: string
  /** Its shortcut, as written in the shortcuts table (`Ctrl+B`). */
  keys?: string
  /** Whether it can run now; none: always. One that cannot is still listed, dimmed, with `why`. */
  when?: () => boolean
  /** Why it cannot run now ("Open a project first"). */
  why?: string | (() => string)
  run: () => void
}

/**
 * How well `text` matches `query`, or null: each word of the query must be
 * found, best at the start of a word of the text, then inside one, then
 * its letters in order (`ntrm` → "new terminal"). Case ignored.
 */
export function commandScore(text: string, query: string): number | null {
  const haystack = text.toLowerCase()
  const words = haystack.split(/[^a-z0-9]+/).filter(Boolean)
  let total = 0
  for (const needle of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    if (words.some((word) => word.startsWith(needle))) total += 100 + needle.length
    else if (haystack.includes(needle)) total += 40 + needle.length
    else {
      const scattered = lettersInOrder(haystack, needle)
      // Letters strewn anywhere ("term" in "settings sidebar and home") are no match: most at word starts or together.
      if (scattered === null || scattered < needle.length * 2) return null
      total += scattered
    }
  }
  return total
}

/** `needle`'s letters in `haystack`, in order: more for each at a word's start or right after the last; null: not there. */
function lettersInOrder(haystack: string, needle: string): number | null {
  let total = 0
  let from = 0
  let last = -2
  for (const char of needle) {
    const at = haystack.indexOf(char, from)
    if (at < 0) return null
    total += 1
    if (at === last + 1) total += 3
    if (at === 0 || !/[a-z0-9]/.test(haystack[at - 1]!)) total += 6
    last = at
    from = at + 1
  }
  return total
}

/** Why `command` cannot run now, in a few words. */
export const whyNot = (command: Command): string => (typeof command.why === 'function' ? command.why() : command.why) ?? 'Not now'

/** Whether `command` can run now. */
export const canRun = (command: Command): boolean => !command.when || command.when()

/**
 * The commands, best first for `query` (those that can run now before
 * those that cannot); with none typed, the ones used last first
 * (`recent`, newest first), then in the table's order.
 */
export function rankCommands(commands: Command[], query: string, recent: string[] = []): Command[] {
  const ready: Command[] = []
  const notReady: Command[] = []
  for (const command of commands) (canRun(command) ? ready : notReady).push(command)
  return [...rank(ready, query, recent), ...rank(notReady, query, recent)]
}

function rank(can: Command[], query: string, recent: string[]): Command[] {
  if (!query.trim()) {
    const at = (command: Command) => {
      const index = recent.indexOf(command.id)
      return index < 0 ? recent.length : index
    }
    return can.map((command, index) => ({ command, index })).sort((a, b) => at(a.command) - at(b.command) || a.index - b.index).map(({ command }) => command)
  }
  const scored: { command: Command; value: number; index: number }[] = []
  can.forEach((command, index) => {
    const label = commandScore(`${command.group} ${command.label}`, query)
    const also = command.also ? commandScore(command.also, query) : null
    const combined = command.also ? commandScore(`${command.group} ${command.label} ${command.also}`, query) : null
    const value = Math.max(label ?? -1, also === null ? -1 : also - 1, combined === null ? -1 : combined - 2)
    if (value >= 0) scored.push({ command, value: value + (recent.includes(command.id) ? 1 : 0), index })
  })
  return scored.sort((a, b) => b.value - a.value || a.index - b.index).map(({ command }) => command)
}
