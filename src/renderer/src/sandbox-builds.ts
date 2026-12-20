/**
 * A sandbox's image built in a terminal kept out of sight
 * (FOUNDATIONAL_DECISIONS.md, 2026-12-13, 2026-12-15): the strip shows its
 * progress (podman's and docker's own steps, `STEP 7/15`), then where it
 * failed and why; a click shows the terminal as a tab, the build's own
 * output. The shell stays; the build's end is told by an escape sequence
 * the terminal does not draw. The agent's own builds (a bash call) are
 * read the same way (`readBuild`).
 */
import { createStore, reconcile } from 'solid-js/store'
import { shellLine } from '../../shared/sandbox-view'
import { api } from './api'
import { plainText, readBuild, type BuildProgress } from './build-output'

export interface Build extends BuildProgress {
  /** The terminal it runs in. */
  terminal: string
  started: number
  /** null: running; else the build's exit code. */
  code: number | null
  /** When it ended. */
  ended?: number
  /** Its output's end, as plain text (the agent is sent it on a failure). */
  tail: string
  /** The terminal is shown as a tab. */
  shown?: boolean
}

const ESC = String.fromCharCode(27)
const BEL = String.fromCharCode(7)
/** What the shell prints when the build ends: an OSC the terminal ignores, with the code. */
const MARK = new RegExp(`${ESC}\\]777;mokaccino-build;(\\d+)${BEL}`)
/** How much of a build's output is kept (its end). */
const TAIL = 16_000

/** By sandbox id and machine (`<id>@<host>`). */
const [builds, setBuilds] = createStore<Record<string, Build>>({})
export { builds }

export const buildKey = (id: string, host: string): string => `${id}@${host}`

/** Listeners and the hidden terminal of the latest build of each key. */
const cleanups = new Map<string, () => void>()

/**
 * Builds with `command` (a shell line) in `terminal`, a terminal just
 * opened (its shell starting); `key`: the sandbox and machine.
 */
export function startBuild(key: string, terminal: string, command: string, onDone: (code: number) => void): void {
  const previous = cleanups.get(key)
  previous?.()
  cleanups.delete(key)
  setBuilds(key, reconcile({ terminal, started: Date.now(), code: null, tail: '' }))
  let seen = ''
  let text = ''
  const decoder = new TextDecoder()
  let listening = true
  let disposed = false
  // Typed once the shell has said something (its prompt), else it shows twice; at most a few seconds later.
  let typed = false
  let late: ReturnType<typeof setTimeout> | undefined
  let soon: ReturnType<typeof setTimeout> | undefined
  const type = () => {
    if (disposed || !listening || typed) return
    typed = true
    const script = `${command}; code=$?; printf '\\033]777;mokaccino-build;%s\\007' "$code"`
    void api.writeTerminal(terminal, `${shellLine(['sh', '-c', script])}\r`)
  }
  const stopExit = api.onTerminalExit((id, code) => {
    if (id !== terminal || !listening) return
    finish(code || 1)
  })
  const stopData = api.onTerminalData((id, data) => {
    if (id !== terminal || !listening) return
    if (!typed) {
      clearTimeout(late)
      if (soon === undefined)
        soon = setTimeout(() => {
          soon = undefined
          type()
        }, 150)
    }
    const chunk = decoder.decode(data, { stream: true })
    seen = (seen + chunk).slice(-4096)
    // Only what the build says: the shell's prompt and the command typed come before it.
    if (typed) {
      text = (text + plainText(chunk)).slice(-TAIL)
      const now = readBuild(text)
      setBuilds(key, { tail: text, ...(now.step && { step: now.step }) })
    }
    const found = MARK.exec(seen)
    if (found) finish(Number(found[1]))
  })
  late = setTimeout(() => {
    late = undefined
    type()
  }, 3000)

  function unsubscribe(): void {
    if (!listening) return
    listening = false
    stopData()
    stopExit()
    clearTimeout(late)
    clearTimeout(soon)
  }

  function finish(code: number): void {
    if (!listening) return
    unsubscribe()
    const error = code !== 0 ? readBuild(text).error : undefined
    setBuilds(key, { code, ended: Date.now(), ...(error && { error }) })
    onDone(code)
  }

  function cleanup(): void {
    if (disposed) return
    disposed = true
    unsubscribe()
    if (cleanups.get(key) === cleanup) cleanups.delete(key)
    // A revealed terminal belongs to its tab. A hidden one stays available for Log until replaced.
    if (!builds[key]?.shown) void api.closeTerminal(terminal).catch(() => undefined)
  }
  cleanups.set(key, cleanup)
}

export const markShown = (key: string): void => setBuilds(key, 'shown', true)
