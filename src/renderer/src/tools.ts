/**
 * Tool calls on one line, as moka prints them (moka `headless.py`,
 * `call_line` / `result_text`): `[bash] pytest -x → exit 1`.
 */
import type { ToolOutcome } from '../../shared'

/** The argument a tool line shows; other tools show all their arguments. */
const MAIN_ARG: Record<string, string> = { bash: 'command', read: 'path', write: 'path', edit: 'path' }
const EXIT = /\n?\[exit:(-?\d+)\]\s*$/

/** `pytest -x` for `[bash] pytest -x`: what the call does, on one line. */
export function callSummary(name: string, args: string): string {
  let parsed: unknown
  try {
    parsed = JSON.parse(args)
  } catch {
    return args
  }
  const key = MAIN_ARG[name]
  if (key && isRecord(parsed) && typeof parsed[key] === 'string') {
    const shown = parsed[key]
    return name === 'bash' && parsed['background'] === true ? `${shown}  (background)` : shown
  }
  return JSON.stringify(parsed)
}

/** The bash command itself, without display annotations such as `(background)`. */
export function bashCommand(args: string): string {
  try {
    const parsed: unknown = JSON.parse(args)
    if (isRecord(parsed) && typeof parsed['command'] === 'string') return parsed['command']
  } catch {
    return args
  }
  return callSummary('bash', args)
}

/** `{ status: "exit 1", output }`: a result's status, and its output without the exit marker. */
export function resultStatus(outcome: ToolOutcome, output: string): { status: string; output: string } {
  const code = outcome === 'completed' ? EXIT.exec(output) : null
  if (code) return { status: `exit ${code[1]}`, output: output.slice(0, code.index) }
  return { status: outcome === 'completed' ? 'ok' : outcome, output }
}

/** The arguments as indented JSON, for the expanded line (as given when not JSON). */
export function prettyArgs(args: string): string {
  try {
    return JSON.stringify(JSON.parse(args), null, 2)
  } catch {
    return args
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * A bash output split on moka's `[stdout]` / `[stderr]` markers, in order.
 * Text before any marker (or with none) is one unnamed stream.
 */
export function streams(output: string): { name: '' | 'stdout' | 'stderr'; text: string }[] {
  const found: { name: '' | 'stdout' | 'stderr'; text: string }[] = []
  let current: { name: '' | 'stdout' | 'stderr'; lines: string[] } = { name: '', lines: [] }
  const flush = () => {
    const text = current.lines.join('\n').replace(/^\n+|\n+$/g, '')
    if (text) found.push({ name: current.name, text })
  }
  for (const line of output.split('\n')) {
    const marker = /^\[(stdout|stderr)\]$/.exec(line)
    if (marker) {
      flush()
      current = { name: marker[1] as 'stdout' | 'stderr', lines: [] }
    } else current.lines.push(line)
  }
  flush()
  return found
}
