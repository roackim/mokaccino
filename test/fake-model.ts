/**
 * A scripted OpenAI-compatible model server for tests: `/models` and streamed
 * `/chat/completions`. Each request takes the next scripted reply; a request
 * with none left gets a 500, so a test never hangs on a missing reply.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

export type Step =
  | { text: string }
  | { reasoning: string }
  | { tool: string; args: Record<string, unknown>; id?: string }
  /** Waits this long before the next step. */
  | { wait: number }
  /** Closes the connection mid-stream. */
  | { drop: true }

/** A streamed reply, or a failure before any byte is streamed. */
export type Reply = Step[] | { status: number; message?: string }

export interface ChatRequest {
  model: string
  messages: { role: string; content?: unknown; [key: string]: unknown }[]
  tools?: unknown[]
  [key: string]: unknown
}

export const MODEL = 'fake-model'
export const CONTEXT_WINDOW = 32768

export class FakeModel {
  readonly requests: ChatRequest[] = []
  /** Each chat request's `Authorization` header (the key moka sent). */
  readonly authorizations: (string | undefined)[] = []
  private readonly replies: Reply[] = []
  private server?: Server
  private calls = 0

  /** Queues replies, answered in order. */
  script(...replies: Reply[]): this {
    this.replies.push(...replies)
    return this
  }

  get pending(): number {
    return this.replies.length
  }

  async start(): Promise<string> {
    this.server = createServer((req, res) => void this.handle(req, res))
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve))
    const { port } = this.server.address() as AddressInfo
    return `http://127.0.0.1:${port}/v1`
  }

  async close(): Promise<void> {
    if (!this.server) return
    this.server.closeAllConnections()
    await new Promise<void>((resolve) => this.server!.close(() => resolve()))
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.method === 'GET' && req.url === '/v1/models') {
      return json(res, 200, {
        object: 'list',
        data: [{ id: MODEL, object: 'model', owned_by: 'test', context_length: CONTEXT_WINDOW, reasoning: { supported_efforts: ["low", "medium", "high"] } }],
      })
    }
    if (req.method === 'POST' && req.url === '/v1/chat/completions') {
      this.requests.push(JSON.parse(await body(req)) as ChatRequest)
      this.authorizations.push(req.headers.authorization)
      const reply = this.replies.shift()
      if (!reply) return json(res, 500, { error: { message: 'no reply scripted' } })
      if (!Array.isArray(reply)) {
        return json(res, reply.status, { error: { message: reply.message ?? 'scripted failure' } })
      }
      return this.stream(res, reply)
    }
    json(res, 404, { error: { message: `no route ${req.method} ${req.url}` } })
  }

  private async stream(res: ServerResponse, steps: Step[]): Promise<void> {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' })
    const send = (delta: Record<string, unknown>, finish: string | null = null) =>
      res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`)
    let tools = 0
    for (const step of steps) {
      if ('wait' in step) await new Promise((resolve) => setTimeout(resolve, step.wait))
      else if ('drop' in step) return void res.destroy()
      else if ('text' in step) send({ content: step.text })
      else if ('reasoning' in step) send({ reasoning_content: step.reasoning })
      else {
        const id = step.id ?? `call_${++this.calls}`
        send({
          tool_calls: [
            {
              index: tools++,
              id,
              type: 'function',
              function: { name: step.tool, arguments: JSON.stringify(step.args) },
            },
          ],
        })
      }
    }
    send({}, tools ? 'tool_calls' : 'stop')
    res.write(
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } })}\n\n`,
    )
    res.end('data: [DONE]\n\n')
  }
}

function json(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}
