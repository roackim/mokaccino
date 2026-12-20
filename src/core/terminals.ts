/**
 * The terminals: a login shell per terminal, in a project's folder, on this
 * machine or the project's host, through the relay (scripts/terminal.py).
 * They live as long as the app; a window that reloads gets what each one
 * showed back (`replay`).
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { StringDecoder } from 'node:string_decoder'
import type { Project, TerminalInfo } from '../shared'

export type { TerminalInfo }
import type { Moka } from './moka'

/** What a terminal keeps of its output, for a window that reloads. */
const KEEP = 512 * 1024
/** The most typed input accepted in one write. */
const WRITE_MAX = 1024 * 1024
/** The size a terminal can be given, in cells. */
const MAX_CELLS = 2000

/** One frame for the relay: its kind (`d` typed, `r` resized), its length, its body. */
export function terminalFrame(kind: 'd' | 'r', body: string | Uint8Array): Buffer {
  const bytes = typeof body === 'string' ? Buffer.from(body, 'utf8') : Buffer.from(body)
  const head = Buffer.alloc(5)
  head.write(kind, 0, 'latin1')
  head.writeUInt32BE(bytes.length, 1)
  return Buffer.concat([head, bytes])
}

export interface TerminalEvents {
  /** What terminal `id` shows next. */
  data: [string, Uint8Array]
  /** Terminal `id` ended. */
  exit: [string, number | null]
}

interface Running {
  info: TerminalInfo
  child?: ChildProcessWithoutNullStreams
  closed: boolean
  kill?: NodeJS.Timeout
  /** Its last output, up to `KEEP` bytes. */
  kept: Buffer[]
  keptBytes: number
}

const cells = (value: unknown, name: string): number => {
  const number = Number(value)
  if (!Number.isInteger(number) || number < 1 || number > MAX_CELLS) throw new Error(`bad ${name}`)
  return number
}

export class Terminals extends EventEmitter<TerminalEvents> {
  private readonly running = new Map<string, Running>()

  /**
   * Opens a terminal in `project`'s folder, through `moka` (its host's); in
   * `sandbox` when given. Resolves with its id once it runs.
   */
  async open(moka: Moka, project: Project, cols: unknown, rows: unknown, sandbox?: string): Promise<string> {
    const width = cells(cols, 'cols')
    const height = cells(rows, 'rows')
    const id = randomUUID()
    const entry: Running = { info: { id, project, ...(sandbox !== undefined && { sandbox }) }, closed: false, kept: [], keptBytes: 0 }
    this.running.set(id, entry)
    let child: ChildProcessWithoutNullStreams
    try {
      child = await moka.terminal(project.path, width, height, sandbox)
    } catch (error) {
      entry.closed = true
      this.running.delete(id)
      throw error
    }
    if (!this.running.has(id) || entry.closed) {
      child.stdin.on('error', () => {})
      child.stdin.end()
      child.kill('SIGKILL')
      return id
    }
    entry.child = child
    const show = (data: Buffer) => {
      if (entry.closed) return
      const kept = data.length > KEEP ? data.subarray(data.length - KEEP) : data
      entry.kept.push(kept)
      entry.keptBytes += kept.length
      while (entry.keptBytes > KEEP && entry.kept.length > 1) entry.keptBytes -= entry.kept.shift()!.length
      this.emit('data', id, new Uint8Array(data))
    }
    child.stdout.on('data', show)
    // The relay's own failures (python3 missing, a folder gone on the host), shown in the terminal.
    const decoder = new StringDecoder('utf8')
    let err = ''
    const stderr = (data?: Buffer) => {
      if (entry.closed) return
      err += data ? decoder.write(data) : decoder.end()
      const hold = data !== undefined && err.endsWith('\r')
      const text = hold ? err.slice(0, -1) : err
      err = hold ? '\r' : ''
      if (text) show(Buffer.from(text.replace(/\r?\n/g, '\r\n'), 'utf8'))
    }
    child.stderr.on('data', (data: Buffer) => stderr(data))
    child.stderr.on('end', () => stderr())
    child.stdin.on('error', () => {})
    child.on('error', (error) => {
      if (entry.closed) return
      show(Buffer.from(`${error.message}\r\n`))
      this.ended(entry, null)
    })
    child.once('close', (code) => {
      clearTimeout(entry.kill)
      if (entry.closed) return
      this.ended(entry, code)
    })
    return id
  }

  private ended(entry: Running, code: number | null): void {
    if (entry.closed || entry.info.exit !== undefined) return
    entry.info.exit = code
    entry.child = undefined
    this.emit('exit', entry.info.id, code)
  }

  /** Bytes typed into terminal `id`. */
  write(id: string, data: unknown): void {
    if (typeof data !== 'string') throw new Error('bad input')
    if (Buffer.byteLength(data, 'utf8') > WRITE_MAX) throw new Error('too much terminal input')
    this.entry(id).child?.stdin.write(terminalFrame('d', data))
  }

  /** Terminal `id`'s new size, in cells. */
  resize(id: string, cols: unknown, rows: unknown): void {
    this.entry(id).child?.stdin.write(terminalFrame('r', `${cells(cols, 'cols')} ${cells(rows, 'rows')}`))
  }

  /** Closes terminal `id`: a hangup for its shell and jobs; it is forgotten. */
  close(id: string): void {
    const entry = this.running.get(id)
    if (!entry || entry.closed) return
    entry.closed = true
    this.running.delete(id)
    const child = entry.child
    if (!child) return
    child.stdin.end()
    // A relay that does not go after the hangup (it should): killed.
    entry.kill = setTimeout(() => child.exitCode === null && child.signalCode === null && child.kill('SIGKILL'), 3000)
    entry.kill.unref()
  }

  /** What terminal `id` showed (its last `KEEP` bytes), and its exit code if it ended. */
  replay(id: string): { data: Uint8Array; exit?: number | null } {
    const entry = this.entry(id)
    return { data: new Uint8Array(Buffer.concat(entry.kept)), exit: entry.info.exit }
  }

  list(): TerminalInfo[] {
    return [...this.running.values()].map((entry) => ({ ...entry.info }))
  }

  /** Closes them all (the app quits). */
  closeAll(): void {
    for (const id of [...this.running.keys()]) this.close(id)
  }

  private entry(id: unknown): Running {
    const entry = typeof id === 'string' ? this.running.get(id) : undefined
    if (!entry) throw new Error('no such terminal')
    return entry
  }
}
