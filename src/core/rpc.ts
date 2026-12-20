/**
 * JSON-RPC 2.0 over a child process's stdio, one message per line, as
 * `moka serve` speaks it (moka `plans/serve.md`, Wire format).
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface, type Interface } from 'node:readline'

/** moka refused a command: a JSON-RPC error. Code 1 means "not now". */
export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message)
    this.name = 'RpcError'
  }
}

/** The process ended before it answered. */
class ConnectionClosed extends Error {
  constructor() {
    super('moka exited before answering')
    this.name = 'ConnectionClosed'
  }
}

interface Pending {
  resolve: (result: unknown) => void
  reject: (error: Error) => void
}

export class RpcConnection {
  private nextId = 1
  private readonly pending = new Map<number, Pending>()
  private readonly lines: Interface
  private closed = false

  /**
   * `onNotification` receives every message without an id (moka's events).
   * `onInvalid` receives a line that is not a JSON-RPC message.
   */
  constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly onNotification: (method: string, params: unknown) => void,
    private readonly onInvalid: (line: string) => void = () => {},
  ) {
    this.lines = createInterface({ input: child.stdout, crlfDelay: Infinity })
    this.lines.on('line', (line) => this.receive(line))
    child.once('close', () => this.close())
    child.once('error', () => this.close())
    // A write after moka exited fails here; the pending request is rejected by close().
    child.stdin.on('error', () => {})
  }

  request<T = unknown>(method: string, params: Record<string, unknown> = {}): Promise<T> {
    if (this.closed) return Promise.reject(new ConnectionClosed())
    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const data = JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'
      this.pending.set(id, { resolve: resolve as (result: unknown) => void, reject })
      this.child.stdin.write(data)
    })
  }

  /** Ends moka's input: moka stops the turn, saves and exits. */
  end(): void {
    this.closed = true
    this.child.stdin.end()
  }

  private receive(line: string): void {
    if (!line.trim()) return
    let message: unknown
    try {
      message = JSON.parse(line)
    } catch {
      return this.onInvalid(line)
    }
    if (typeof message !== 'object' || message === null) return this.onInvalid(line)
    const parsed = message as Record<string, unknown>
    const { id, method, params, result, error } = parsed
    if (typeof method === 'string' && id === undefined) return this.onNotification(method, params)
    const pending = typeof id === 'number' ? this.pending.get(id) : undefined
    if (!pending) return this.onInvalid(line)
    this.pending.delete(id as number)
    if ('error' in parsed && error !== undefined && error !== null) {
      if (typeof error === 'object') {
        const { code, message: text } = error as { code?: unknown; message?: unknown }
        pending.reject(new RpcError(typeof code === 'number' ? code : 0, String(text ?? 'error')))
      } else pending.reject(new RpcError(0, String(error)))
    } else {
      pending.resolve(result)
    }
  }

  private close(): void {
    this.closed = true
    this.lines.close()
    for (const pending of this.pending.values()) pending.reject(new ConnectionClosed())
    this.pending.clear()
  }
}
