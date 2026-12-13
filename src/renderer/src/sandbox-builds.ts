/**
 * A sandbox's image built in a terminal kept out of sight
 * (FOUNDATIONAL_DECISIONS.md, 2026-12-13): the editor shows "Building…"
 * with the time; a click shows the terminal as a tab, the build's own
 * output. The shell stays; the build's end is told by an escape sequence
 * the terminal does not draw.
 */
import { createStore } from 'solid-js/store'
import { api } from './api'

interface Build {
  /** The terminal it runs in. */
  terminal: string
  started: number
  /** null: running; else the build's exit code. */
  code: number | null
  /** The terminal is shown as a tab. */
  shown?: boolean
}

/** By sandbox id and machine (`<id>@<host>`). */
const [builds, setBuilds] = createStore<Record<string, Build>>({})
export { builds }

/** What the shell prints when the build ends: an OSC the terminal ignores, with the code. */
const MARK = new RegExp(`${String.fromCharCode(27)}\\]777;mokaccino-build;(\\d+)${String.fromCharCode(7)}`)

export const buildKey = (id: string, host: string): string => `${id}@${host}`

/**
 * Builds with `command` (a shell line) in `terminal`, a terminal just
 * opened (its shell starting); `key`: the sandbox and machine.
 */
export function startBuild(key: string, terminal: string, command: string, onDone: (code: number) => void): void {
  setBuilds(key, { terminal, started: Date.now(), code: null })
  let seen = ''
  const decoder = new TextDecoder()
  // Typed once the shell has said something (its prompt), else it shows twice; at most a few seconds later.
  let typed = false
  const type = () => {
    if (typed) return
    typed = true
    void api.writeTerminal(terminal, `${command}; printf '\\033]777;mokaccino-build;%s\\007' $?\r`)
  }
  const late = setTimeout(type, 3000)
  const stop = api.onTerminalData((id, data) => {
    if (id !== terminal) return
    if (!typed) {
      clearTimeout(late)
      setTimeout(type, 150)
    }
    seen = (seen + decoder.decode(data, { stream: true })).slice(-4096)
    const found = MARK.exec(seen)
    if (!found) return
    stop()
    const code = Number(found[1])
    setBuilds(key, 'code', code)
    onDone(code)
  })
}

export const markShown = (key: string): void => setBuilds(key, 'shown', true)
