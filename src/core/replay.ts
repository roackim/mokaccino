/**
 * A past conversation as the events a live session sends, from `moka
 * replay` (a conversation file read by moka itself, as the events `moka
 * serve` sends), so the window draws past and live sessions with one code
 * path, and the file's format stays moka's alone.
 */
import type { ReplayEvent, SessionEvent, ToolOutcome } from '../shared'

/** The events of `moka replay`'s output (JSON lines). A line that is not an event is skipped. */
export function replayEvents(output: string): SessionEvent[] {
  const events: SessionEvent[] = []
  for (const line of output.split('\n')) {
    if (!line.trim()) continue
    let event: ReplayEvent
    try {
      event = JSON.parse(line) as ReplayEvent
    } catch {
      continue
    }
    if (typeof event !== 'object' || event === null || typeof event.type !== 'string') continue
    if (event.type === 'UserMessage') {
      // A user message, as mokaccino sends it live: its images to show (the file's bytes; none: unavailable).
      const images = (Array.isArray(event.images) ? event.images : []).map((image) => ({
        n: image.n,
        name: image.name,
        url: image.data ? `data:${image.mime};base64,${image.data}` : '',
      }))
      events.push({ v: event.v, type: 'User', text: event.text, ...(images.length && { images }) })
      continue
    }
    // An old file may hold any word: one mokaccino does not know is `unknown`.
    if (event.type === 'ToolResult') event.outcome = toolOutcome(event.outcome)
    events.push(event)
  }
  return events
}

const TOOL_OUTCOMES: readonly ToolOutcome[] = ['completed', 'denied', 'cancelled', 'stopped', 'error', 'unknown']
const toolOutcome = (word: unknown): ToolOutcome => TOOL_OUTCOMES.find((one) => one === word) ?? 'unknown'
