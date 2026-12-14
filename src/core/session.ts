/**
 * One conversation: one `moka serve` process, its status and its events.
 *
 * Every event moka sends is numbered (`seq`, from 1) and kept in memory while
 * the process runs, so a reloaded window asks for what follows the last
 * number it has and loses nothing (design_base.md, Architecture).
 */
import { EventEmitter } from 'node:events'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import {
  EVENT_SCHEMA,
  inTurn,
  PROTOCOL,
  type Answers,
  type EventOf,
  type MokaEvent,
  type Numbered,
  type PastedImage,
  type SessionEvent,
  type Settings,
  type Status,
  type TurnOutcome,
} from '../shared'

export type { Numbered, Status }
import { lastLine, type Moka } from './moka'
import { RpcConnection } from './rpc'

export interface SessionOptions {
  moka: Moka
  /** The project folder moka works in. */
  cwd: string
  settings?: Settings
  /** The conversation file moka starts from (`--load`). */
  load?: string
  /** The conversation file moka writes after every turn (`--save`). */
  save?: string
}

/** moka refused to start (exit code 2: a bad name; 1: a server down; ...). */
export class StartError extends Error {
  constructor(
    readonly exitCode: number | null,
    readonly stderr: string,
  ) {
    super(lastLine(stderr) || `moka exited (${exitCode})`)
    this.name = 'StartError'
  }
}

/** How long moka gets to save and exit once its input is closed. */
const CLOSE_GRACE_MS = 10_000
/** The stderr kept for error messages. */
const STDERR_KEEP = 16 * 1024

export interface SessionEvents {
  event: [Numbered]
  status: [Status]
}

export class Session extends EventEmitter<SessionEvents> {
  private _status: Status = 'stopped'
  private _ready?: EventOf<'Ready'>
  private _lastOutcome?: TurnOutcome
  private readonly buffer: Numbered[] = []
  private seq = 0
  private child?: ChildProcessWithoutNullStreams
  private rpc?: RpcConnection
  private stderr = ''
  private exited?: Promise<number | null>
  /** The tool calls waiting for approval, by id. */
  private readonly approvals = new Set<string>()
  /** The ids of the questions waiting for answers (one form at a time). */
  private questions?: string[]

  constructor(private readonly options: SessionOptions) {
    super()
  }

  get status(): Status {
    return this._status
  }

  /** What moka said it runs with (the `Ready` event), once started. */
  get ready(): EventOf<'Ready'> | undefined {
    return this._ready
  }

  /** How the last turn ended. */
  get lastOutcome(): TurnOutcome | undefined {
    return this._lastOutcome
  }

  /** What waits for the user: tool calls to approve, questions to answer. */
  get waiting(): { approvals: string[]; questions: string[] } {
    return { approvals: [...this.approvals], questions: [...(this.questions ?? [])] }
  }

  /** The kept events numbered above `seq` (all of them for 0). */
  since(seq = 0): Numbered[] {
    return this.buffer.filter((numbered) => numbered.seq > seq)
  }

  /**
   * The events of a past conversation (the conversation reader's), numbered
   * first: only into an empty stream.
   */
  restore(events: SessionEvent[]): void {
    if (this.seq) throw new Error('the session already has events')
    for (const event of events) this.push(event)
    if (events.length) this.push({ v: EVENT_SCHEMA, type: 'Restored' })
  }

  /**
   * Starts moka and waits for its `Ready`. Rejects with a StartError if moka
   * refuses. `load`: the conversation file to start from (default: the
   * `load` option).
   */
  async start(load = this.options.load): Promise<EventOf<'Ready'>> {
    if (this._status !== 'stopped' && this._status !== 'crashed') {
      throw new Error(`session is ${this._status}`)
    }
    const { moka, cwd } = this.options
    // The app's startup first (the shell's environment, the config folder).
    await moka.ready()
    if (this._status !== 'stopped' && this._status !== 'crashed') {
      throw new Error(`session is ${this._status}`)
    }
    this.stderr = ''
    this._ready = undefined
    const child = moka.spawn(['serve', ...this.flags(load)], cwd)
    this.child = child
    this.setStatus('starting')

    const ready = new Promise<EventOf<'Ready'>>((resolve, reject) => {
      const onEvent = ({ event }: Numbered) => {
        if (event.type !== 'Ready') return
        this.off('event', onEvent)
        resolve(event)
      }
      this.on('event', onEvent)
      // Kept for the process's life: an unheard 'error' would throw.
      child.on('error', (error) => reject(new StartError(null, error.message)))
      child.once('close', (code) => {
        this.off('event', onEvent)
        reject(new StartError(code, this.stderr))
      })
    })

    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (text: string) => {
      this.stderr = (this.stderr + text).slice(-STDERR_KEEP)
    })
    this.exited = new Promise((resolve) => child.once('close', (code) => resolve(code)))
    child.once('close', (code, signal) => {
      if (this.child !== child) return
      this.child = undefined
      this.rpc = undefined
      this.clearWaiting()
      if (this._status === 'stopped' || this._status === 'starting') return
      const last = lastLine(this.stderr)
      this.push({ v: EVENT_SCHEMA, type: 'Failure', message: `moka exited (${signal ?? code})${last ? `: ${last}` : ''}` })
      this.setStatus('crashed')
    })
    this.rpc = new RpcConnection(child, (method, params) => {
      if (method === 'event') this.receive(params as MokaEvent)
    })

    let event: EventOf<'Ready'>
    try {
      event = await ready
    } catch (error) {
      this.setStatus('crashed')
      this.push({ v: EVENT_SCHEMA, type: 'Failure', message: `moka could not start: ${(error as Error).message}` })
      throw error
    }
    if (event.protocol !== PROTOCOL) {
      await this.close()
      throw new StartError(null, `moka ${event.moka} speaks protocol ${event.protocol}, mokaccino ${PROTOCOL}`)
    }
    // The events' form, once: Ready's is every event's of that moka (lockstep).
    if (event.v !== EVENT_SCHEMA) {
      await this.close()
      throw new StartError(null, `moka ${event.moka} writes events of version ${event.v}, mokaccino reads ${EVENT_SCHEMA}`)
    }
    return event
  }

  /** Starts a turn, or steers the running one. */
  async prompt(text: string, images: PastedImage[] = []): Promise<{ steered: boolean }> {
    const rpc = this.connection()
    // Numbered before moka's answer, so it comes before the turn's events.
    const queued = inTurn(this._status)
    this.push({
      v: EVENT_SCHEMA,
      type: 'User',
      text,
      ...(queued && { queued }),
      ...(images.length && {
        images: images.map(({ n, name, mime, data }) => ({ n, name, url: `data:${mime};base64,${data}` })),
      }),
    })
    let result: { steered: boolean }
    try {
      result = await rpc.request<{ steered: boolean }>('prompt', {
        text,
        ...(images.length && { images: images.map(({ n, name, data }) => ({ n, name, data })) }),
      })
    } catch (error) {
      this.push({ v: EVENT_SCHEMA, type: 'Failure', message: `not sent: ${(error as Error).message}` })
      throw error
    }
    if (!result.steered) this.setStatus('running')
    return result
  }

  /** Stops the running turn. `stopped` is false when none ran. */
  async stop(): Promise<{ stopped: boolean }> {
    return this.connection().request('stop')
  }

  /** Stops one running command (a background one), the turn going on. */
  async kill(id: string): Promise<void> {
    await this.connection().request('kill', { id })
  }

  /** Approves a tool call that waits for approval. */
  async approve(id: string): Promise<void> {
    if (!this.approvals.has(id)) throw new Error('no such tool call waits for approval')
    await this.connection().request('approve', { id })
    this.decided(id)
  }

  /** Denies a tool call that waits for approval; `reason` reaches the model. */
  async deny(id: string, reason = ''): Promise<void> {
    if (!this.approvals.has(id)) throw new Error('no such tool call waits for approval')
    await this.connection().request('deny', { id, reason })
    this.decided(id)
  }

  /** Answers the waiting questions, by question id; null dismisses them. */
  async answer(answers: Answers | null): Promise<void> {
    const waiting = this.questions
    if (!waiting) throw new Error('no question waits for an answer')
    if (answers && Object.keys(answers).some((id) => !waiting.includes(id))) {
      throw new Error('no such question waits for an answer')
    }
    await this.connection().request('answer', { answers })
    this.questions = undefined
    this.updateWaiting()
  }

  /**
   * Cuts moka's history back, between turns: from the entry `id` on, or from
   * the result of tool call `call` on. moka saves the file at once.
   */
  async rewind(target: { id: string } | { call: string }): Promise<void> {
    await this.connection().request('rewind', target)
  }

  /** Starts a turn that carries on from the history (its unanswered calls run again). */
  async resume(): Promise<void> {
    await this.connection().request('resume')
    this.setStatus('running')
  }

  /** Compacts the history now, between turns: moka runs it as a turn (its events, then `TurnEnded`). */
  async compact(): Promise<void> {
    await this.connection().request('compact')
    this.setStatus('running')
  }

  /**
   * The transcript starts over: `Reset`, then `events` (the cut conversation,
   * read back). The kept events before it go.
   */
  reset(events: SessionEvent[]): void {
    this.buffer.length = 0
    this.push({ v: EVENT_SCHEMA, type: 'Reset' })
    for (const event of events) this.push(event)
  }

  /** The files and folders moka's `@` picker lists. */
  async files(): Promise<string[]> {
    const { files } = await this.connection().request<{ files: string[] }>('files')
    return files
  }

  /**
   * Closes moka's input: moka stops the turn, saves and exits. Killed if it
   * has not exited after a grace period. Resolves with its exit code.
   */
  async close(): Promise<number | null> {
    const child = this.child
    if (!child || !this.exited) return null
    this.setStatus('stopped')
    this.rpc?.end()
    const timer = setTimeout(() => child.kill('SIGTERM'), CLOSE_GRACE_MS)
    try {
      return await this.exited
    } finally {
      clearTimeout(timer)
    }
  }

  private flags(load: string | undefined): string[] {
    const { settings = {}, save } = this.options
    const flags: string[] = []
    if (load) flags.push('--load', load)
    if (save) flags.push('--save', save)
    if (settings.server) flags.push('--server', settings.server)
    if (settings.model) flags.push('--model', settings.model)
    if (settings.effort) flags.push('--effort', settings.effort)
    if (settings.role) flags.push('--role', settings.role)
    if (settings.sandbox === null) flags.push('--no-sandbox')
    else if (settings.sandbox) flags.push('--sandbox', settings.sandbox)
    return flags
  }

  private connection(): RpcConnection {
    if (!this.rpc || this._status === 'starting') throw new Error('moka is not running')
    return this.rpc
  }

  private push(event: SessionEvent): void {
    const numbered = { seq: ++this.seq, at: Date.now(), event }
    this.buffer.push(numbered)
    this.emit('event', numbered)
  }

  private receive(given: MokaEvent): void {
    // Ready's history (the conversation loaded, images embedded) is read by nothing here: not kept,
    // not sent, as it would be once more at each start and restart.
    const event: MokaEvent = given.type === 'Ready' ? { ...given, history: [] } : given
    this.push(event)
    // The status changes after the event that caused it is out.
    switch (event.type) {
      case 'Ready':
        this._ready = event
        this.setStatus('idle')
        break
      case 'Start':
      case 'BackgroundDone':
        // A turn can start without a prompt: a background command ended.
        if (this._status === 'idle') this.setStatus('running')
        break
      case 'PermissionRequest':
        if (!event.auto) {
          this.approvals.add(event.id)
          this.updateWaiting()
        }
        break
      case 'Questions':
        this.questions = event.items.map((item) => item.id)
        this.updateWaiting()
        break
      case 'ToolStarted':
      case 'ToolResult':
        this.decided(event.id)
        break
      case 'TurnEnded':
        this._lastOutcome = event.outcome
        this.clearWaiting()
        this.setStatus('idle')
        break
    }
  }

  /** A tool call is no longer waiting (approved, denied, answered or run). */
  private decided(id: string): void {
    this.approvals.delete(id)
    if (this.questions?.includes(id)) this.questions = undefined
    this.updateWaiting()
  }

  private clearWaiting(): void {
    this.approvals.clear()
    this.questions = undefined
  }

  /** During a turn: a question first, then an approval, else running. */
  private updateWaiting(): void {
    if (!inTurn(this._status)) return
    this.setStatus(this.questions ? 'question' : this.approvals.size ? 'approval' : 'running')
  }

  private setStatus(status: Status): void {
    if (status === this._status) return
    this._status = status
    this.emit('status', status)
  }
}
