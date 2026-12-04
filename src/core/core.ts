/**
 * The core: every session, and the intents the window sends, checked before
 * they reach moka. A session's moka starts on its first message.
 */
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { SessionInfo } from './events'
import type { Moka } from './moka'
import { Session, type Numbered, type Settings } from './session'

export type { SessionInfo }

/** The longest message accepted from the window. */
export const MAX_PROMPT = 1024 * 1024

export interface CoreEvents {
  event: [string, Numbered]
  status: [SessionInfo]
}

interface Entry {
  session: Session
  project: string
  starting?: Promise<unknown>
}

export class Core extends EventEmitter<CoreEvents> {
  private readonly sessions = new Map<string, Entry>()

  constructor(private readonly moka: Moka) {
    super()
  }

  /** A new session in `project`; moka starts on its first message. */
  create(project: string, settings: Settings = {}): SessionInfo {
    const id = randomUUID()
    const session = new Session({ moka: this.moka, cwd: project, settings })
    const entry: Entry = { session, project }
    this.sessions.set(id, entry)
    session.on('event', (numbered) => this.emit('event', id, numbered))
    session.on('status', () => this.emit('status', this.info(id, entry)))
    return this.info(id, entry)
  }

  list(): SessionInfo[] {
    return [...this.sessions].map(([id, entry]) => this.info(id, entry))
  }

  /** The session's events numbered above `after`. */
  since(id: string, after: number): Numbered[] {
    return this.entry(id).session.since(after)
  }

  /** Sends a message: starts a turn, or steers the running one. */
  async prompt(id: string, text: string): Promise<void> {
    const entry = this.entry(id)
    if (!text.trim()) throw new Error('empty message')
    if (text.length > MAX_PROMPT) throw new Error('message too long')
    const { session } = entry
    if (session.status === 'stopped' || session.status === 'crashed') {
      entry.starting ??= session.start().finally(() => (entry.starting = undefined))
    }
    if (entry.starting) {
      // A failed start is in the session's events (a Failure).
      if (!(await entry.starting.then(() => true, () => false))) return
    }
    await session.prompt(text)
  }

  /** Stops the session's running turn, if any. */
  async stop(id: string): Promise<void> {
    const { session } = this.entry(id)
    if (session.status === 'running') await session.stop()
  }

  /** Closes every moka: each stops, saves and exits. */
  async close(): Promise<void> {
    await Promise.all([...this.sessions.values()].map(({ session }) => session.close()))
  }

  private entry(id: string): Entry {
    const entry = typeof id === 'string' ? this.sessions.get(id) : undefined
    if (!entry) throw new Error('no such session')
    return entry
  }

  private info(id: string, { session, project }: Entry): SessionInfo {
    return { id, project, status: session.status, lastOutcome: session.lastOutcome }
  }
}
