/**
 * Reads a moka conversation file (`--save`) into the events a live session
 * sends, so the window draws past and live sessions with one code path.
 *
 * It follows moka's own redraw (moka `sessions.turn_events` and the TUI's
 * `_rebuild_ui_from_history`): one event per saved message, whole text. The
 * file format is shared with moka, in lockstep. Unknown or broken entries
 * are skipped, never fatal.
 */
import { EVENT_SCHEMA, type Answer, type Question, type SessionEvent, type ToolOutcome } from '../shared'

type Entry = Record<string, unknown>

const COMPACTION_MARKER = '[COMPACTION_SUMMARY]'
const ASK = 'ask'

/** The events of a conversation file's text. Throws when it is not one. */
export function readConversation(text: string): SessionEvent[] {
  const data: unknown = JSON.parse(text)
  const history = Array.isArray(data) ? data : isEntry(data) ? data['history'] : undefined
  if (!Array.isArray(history)) throw new Error('not a conversation file: no history')
  return historyEvents(history.filter(isEntry))
}

function historyEvents(history: Entry[]): SessionEvent[] {
  const events = replay(history)
  if (history.length) events.push({ v: EVENT_SCHEMA, type: 'ContextEstimate', tokens: estimateTokens(history) })
  return events
}

/** Characters per token in moka's estimate (moka `compaction.CHARS_PER_TOKEN`). */
const CHARS_PER_TOKEN = 3

/**
 * moka's `estimate_tokens` over what its next request would send: the history
 * from the last compaction marker on (images are not counted: the file only
 * references them).
 */
function estimateTokens(history: Entry[]): number {
  let start = 0
  history.forEach((entry, index) => {
    if (entry['role'] === 'assistant' && str(entry['content']).startsWith(COMPACTION_MARKER)) start = index
  })
  let chars = 0
  for (const entry of history.slice(start)) {
    const content = entry['content']
    if (Array.isArray(content)) {
      for (const part of content) if (isEntry(part) && part['type'] === 'text') chars += str(part['text']).length
    } else if (content !== undefined && content !== null) chars += String(content).length
    chars += str(entry['reasoning_content']).length
    if (Array.isArray(entry['tool_calls']) && entry['tool_calls'].length) chars += JSON.stringify(entry['tool_calls']).length
  }
  return Math.floor(chars / CHARS_PER_TOKEN)
}

function replay(history: Entry[]): SessionEvent[] {
  const results = new Map<string, Entry>()
  for (const entry of history) {
    if (entry['role'] === 'tool' && typeof entry['tool_call_id'] === 'string') results.set(entry['tool_call_id'], entry)
  }

  const events: SessionEvent[] = []
  const push = (event: DistributiveOmit<SessionEvent, 'v'>) => events.push({ v: EVENT_SCHEMA, ...event } as SessionEvent)
  let inTurn = false
  const endTurn = () => {
    if (inTurn) push({ type: 'TurnEnded', outcome: 'done' })
    inTurn = false
  }

  for (const entry of history) {
    const role = entry['role']
    const content = typeof entry['content'] === 'string' ? entry['content'] : ''
    const id = typeof entry['id'] === 'string' ? entry['id'] : ''

    if (role === 'user' && entry['source'] === 'tool') {
      // Images reads returned: each goes back to its read, in order.
      readImages(events, (Array.isArray(entry['images']) ? entry['images'] : []).filter(isEntry))
      continue
    }
    if (role === 'user' && entry['source'] === 'background') {
      push({ type: 'BackgroundDone', message_id: id, label: str(entry['label']) || 'background command ended' })
      inTurn = true
      continue
    }
    if (role === 'assistant' && content.startsWith(COMPACTION_MARKER)) {
      push({ type: 'CompactionStarted' })
      push({ type: 'CompactionText', text: content.split('\n\n').slice(1).join('\n\n') })
      push({ type: 'Compacted', marker_id: id })
      continue
    }
    if (role === 'assistant') {
      for (const event of assistantEvents(entry, results)) push(event)
      inTurn = true
      continue
    }
    if (role === 'user') {
      endTurn()
      const images = (Array.isArray(entry['images']) ? entry['images'] : []).filter(isEntry).map((image) => ({
        n: typeof image['n'] === 'number' ? image['n'] : 0,
        name: str(image['name']) || 'image',
        // The file embeds each image's bytes (moka `images.embed`); none: shown as unavailable.
        url: str(image['data']) ? `data:${str(image['mime']) || 'image/png'};base64,${str(image['data'])}` : '',
      }))
      push({ type: 'User', text: content, ...(images.length && { images }) })
      // Its id, as moka sends it live (an edit cuts from it).
      if (id) push({ type: 'Start', message_id: id, role: 'user' })
      inTurn = true
      continue
    }
    if (role === 'system' && content) push({ type: 'Notice', message: content, level: 'info' })
  }
  endTurn()
  return events
}

/**
 * Gives the images a reply's reads returned (moka keeps them in a
 * `source: tool` entry after the results) to those reads, as live: in
 * order, to each read whose result says its image was attached.
 */
function readImages(events: SessionEvent[], images: Entry[]): void {
  const reads: Extract<SessionEvent, { type: 'ToolResult' }>[] = []
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index]!
    if (event.type === 'Start') break
    if (event.type === 'ToolResult' && event.name === 'read' && /^\[image: .* — attached\]$/.test(event.output)) {
      reads.unshift(event)
    }
  }
  reads.forEach((read, index) => {
    const image = images[index]
    if (!image) return
    read.image = {
      name: str(image['name']) || 'image',
      mime: str(image['mime']) || 'image/png',
      data: str(image['data']) || null,
    }
  })
}

/** One saved reply, as the events that drew it live (moka `turn_events`). */
function assistantEvents(entry: Entry, results: Map<string, Entry>): DistributiveOmit<SessionEvent, 'v'>[] {
  const events: DistributiveOmit<SessionEvent, 'v'>[] = [
    { type: 'Start', message_id: str(entry['id']), role: 'assistant' },
  ]
  const reasoning = str(entry['reasoning'])
  if (reasoning) {
    const seconds = entry['thought_seconds']
    events.push({ type: 'Reasoning', text: reasoning, seconds: typeof seconds === 'number' ? seconds : null })
  }
  const content = str(entry['content'])
  if (content) events.push({ type: 'Token', text: content })

  const calls = (Array.isArray(entry['tool_calls']) ? entry['tool_calls'] : []).filter(isEntry)
  for (let index = 0; index < calls.length; index++) {
    const call = calls[index]!
    const fn = isEntry(call['function']) ? call['function'] : undefined
    if (!fn) continue
    const id = str(call['id'])
    const name = str(fn['name']) || 'unknown'
    const args = str(fn['arguments']) || '{}'
    const result = results.get(id)

    if (name === ASK) {
      // A run of adjacent answered asks is one form, as it was live.
      const run: { question: Question; args: string; result: Entry }[] = []
      for (; index < calls.length; index++) {
        const next = calls[index]!
        const nextFn = isEntry(next['function']) ? next['function'] : undefined
        if (str(nextFn?.['name']) !== ASK) break
        const nextResult = results.get(str(next['id']))
        const question = parseQuestion(str(next['id']), str(nextFn?.['arguments']))
        if (question && nextResult && nextResult['outcome'] !== 'error') {
          run.push({ question, args: str(nextFn?.['arguments']), result: nextResult })
        }
      }
      index--
      if (!run.length) continue
      // As live: the first call, the form, then each call and its answer.
      run.forEach(({ question, args: asked, result: answered }, position) => {
        events.push({ type: 'ToolCall', id: question.id, name: ASK, args: asked })
        if (position === 0) events.push({ type: 'Questions', items: run.map((asking) => asking.question) })
        events.push(toolResult(question.id, ASK, answered))
      })
      continue
    }

    events.push({ type: 'ToolCall', id, name, args })
    if (!result) continue // moka quit while it waited for approval
    events.push({
      type: 'PermissionRequest',
      id,
      name,
      args,
      prompt: '',
      auto: true,
      diff: str(result['diff']),
      rule: str(result['rule']),
    })
    events.push(toolResult(id, name, result))
  }
  return events
}

function toolResult(id: string, name: string, result: Entry): Extract<DistributiveOmit<SessionEvent, 'v'>, { type: 'ToolResult' }> {
  const answer = isEntry(result['answer']) ? result['answer'] : undefined
  return {
    type: 'ToolResult',
    id,
    name,
    // An old file may hold any word: one mokaccino does not know is `unknown`.
    outcome: toolOutcome(str(result['outcome'])),
    output: str(result['output']) || str(result['content']),
    answer: answer
      ? {
          choices: Array.isArray(answer['choices']) ? answer['choices'].filter((c) => typeof c === 'string') : [],
          text: str(answer['text']),
        } satisfies Answer
      : null,
    rule: str(result['rule']),
    message: str(result['message']),
  }
}

/** An `ask` call's question, or undefined when its arguments are invalid (moka `ask.parse`). */
function parseQuestion(id: string, args: string): Question | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(args)
  } catch {
    return undefined
  }
  if (!isEntry(parsed)) return undefined
  const question = parsed['question']
  if (typeof question !== 'string' || !question.trim()) return undefined
  const options = parsed['options'] ?? []
  if (!Array.isArray(options) || !options.every((option) => typeof option === 'string' && option.trim())) {
    return undefined
  }
  return {
    id,
    question: question.trim(),
    options: (options as string[]).map((option) => option.trim()),
    multiple: parsed['multiple'] === true,
    label: str(parsed['label']).trim(),
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never

function isEntry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

const TOOL_OUTCOMES: readonly ToolOutcome[] = ['completed', 'denied', 'cancelled', 'stopped', 'error', 'unknown']
const toolOutcome = (word: string): ToolOutcome => TOOL_OUTCOMES.find((one) => one === word) ?? 'unknown'
