/**
 * The core driving a real `moka serve` against the fake model: one session,
 * its event stream, prompt, stop and steer, saving and loading, failures.
 */
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RpcConnection, RpcError } from '../src/core/rpc'
import { Moka } from '../src/core/moka'
import { Session, StartError, type Status } from '../src/core/session'
import { EVENT_SCHEMA, PROTOCOL } from '../src/shared'
import { MODEL } from './fake-model'
import { mokaEnv, next, tokens, type MokaEnv } from './moka-env'

let env: MokaEnv

beforeEach(async () => {
  env = await mokaEnv()
})

afterEach(async () => {
  vi.useRealTimers()
  await env.dispose()
})

describe('a session', () => {
  it('starts, streams a turn and numbers every event', async () => {
    env.model.script([{ reasoning: 'thinking' }, { text: 'Hello ' }, { text: 'there' }])
    const session = env.session()
    const statuses: Status[] = []
    session.on('status', (status) => statuses.push(status))

    const ready = await session.start()
    expect(ready).toMatchObject({ type: 'Ready', protocol: 1, server: 'fake', model: MODEL, sandbox: null })
    expect(session.status).toBe('idle')

    expect(await session.prompt('hi')).toEqual({ steered: false })
    const ended = await next(session, 'TurnEnded')
    expect(ended.outcome).toBe('done')
    expect(session.lastOutcome).toBe('done')
    expect(session.status).toBe('idle')
    expect(statuses).toEqual(['starting', 'idle', 'running', 'idle'])

    expect(tokens(session)).toBe('Hello there')
    const types = session.since().map(({ event }) => event.type)
    expect(types[0]).toBe('Ready')
    expect(types).toContain('Reasoning')
    expect(session.since().map(({ seq }) => seq)).toEqual(types.map((_, index) => index + 1))
    expect(env.model.requests.at(-1)?.messages.at(-1)).toMatchObject({ role: 'user', content: 'hi' })
  })

  it('gives a reloaded window only the events it missed', async () => {
    env.model.script([{ text: 'one' }], [{ text: 'two' }])
    const session = env.session()
    await session.start()
    await session.prompt('first')
    const first = await next(session, 'TurnEnded')
    await session.prompt('second')
    await next(session, 'TurnEnded', first.seq)

    const missed = session.since(first.seq)
    expect(missed[0]?.seq).toBe(first.seq + 1)
    expect(tokens(session, first.seq)).toBe('two')
  })

  it('stops a turn and takes the next prompt', async () => {
    env.model.script([{ text: 'long ' }, { wait: 30_000 }, { text: 'never' }], [{ text: 'after' }])
    const session = env.session()
    await session.start()
    await session.prompt('go')
    await next(session, 'Token')

    expect(await session.stop()).toEqual({ stopped: true })
    const stopped = await next(session, 'TurnEnded')
    expect(stopped.outcome).toBe('stopped')
    expect(await session.stop()).toEqual({ stopped: false })

    await session.prompt('again')
    expect((await next(session, 'TurnEnded', stopped.seq)).outcome).toBe('done')
    expect(tokens(session, stopped.seq)).toBe('after')
  })

  it('steers a running turn', async () => {
    env.model.script([{ text: 'working' }, { wait: 1_000 }], [{ text: 'steered' }])
    const session = env.session()
    await session.start()
    await session.prompt('go')
    await next(session, 'Token')

    expect(await session.prompt('also this')).toEqual({ steered: true })
    // Marked held: the window shows it apart until moka takes it.
    const sent = session.since().filter(({ event }) => event.type === 'User')
    expect(sent.map(({ event }) => event.type === 'User' && !!event.queued)).toEqual([false, true])
    const ended = await next(session, 'TurnEnded')
    // Without a tool call there is no boundary to join: the steer is the next turn.
    await next(session, 'TurnEnded', ended.seq)
    const users = env.model.requests.at(-1)!.messages.filter((message) => message.role === 'user')
    expect(users.map((message) => message.content)).toEqual(['go', 'also this'])
  })

  it('saves after every turn and loads it again', async () => {
    const file = join(env.root, 'conversation.json')
    env.model.script([{ text: 'remembered' }], [{ text: 'still here' }])
    const first = env.session({ save: file })
    await first.start()
    await first.prompt('remember this')
    await next(first, 'TurnEnded')
    // moka saves just after TurnEnded, while the process keeps running.
    const saved = await vi.waitFor(() => {
      const data = JSON.parse(readFileSync(file, 'utf8')) as { history: { content: string }[] }
      expect(data.history.at(-1)?.content).toBe('remembered')
      return data
    })
    expect(await first.close()).toBe(0)
    expect(first.status).toBe('stopped')

    const second = env.session({ load: file, save: file })
    await second.start()
    // moka loaded it (the request below carries it); the Ready kept and sent does not hold it again.
    expect(saved.history.length).toBeGreaterThan(0)
    const kept = second.since().find((numbered) => numbered.event.type === 'Ready')!.event as { history: unknown[] }
    expect(kept.history).toEqual([])
    await second.prompt('and now?')
    await next(second, 'TurnEnded')
    const contents = env.model.requests.at(-1)!.messages.map((message) => message.content)
    expect(contents).toEqual(expect.arrayContaining(['remember this', 'remembered', 'and now?']))
  })

  it('lists the project files for the @ picker', async () => {
    writeFileSync(join(env.project, 'notes.md'), '')
    const session = env.session()
    await session.start()
    expect(await session.files()).toContain('notes.md')
  })
})

describe('failures', () => {
  it('reports a missing moka', async () => {
    const session = new Session({ moka: new Moka({ command: [join(env.root, 'no-moka')] }), cwd: env.project })
    const error = await session.start().catch((error: unknown) => error)
    expect(error).toBeInstanceOf(StartError)
    expect((error as StartError).message).toContain('ENOENT')
    expect(session.status).toBe('crashed')
  })

  it('reports why moka refused to start', async () => {
    const session = env.session({ settings: { model: 'no-such-model' } })
    const error = await session.start().catch((error: unknown) => error)
    expect(error).toBeInstanceOf(StartError)
    expect((error as StartError).exitCode).toBe(2)
    expect((error as StartError).message).toContain('no-such-model')
    expect(session.status).toBe('crashed')
  })

  it('reports a missing conversation file', async () => {
    const session = env.session({ load: join(env.root, 'missing.json') })
    const error = (await session.start().catch((error: unknown) => error)) as StartError
    expect(error.message).toContain('no such file')
  })

  it('fails the turn on a server error and carries on', async () => {
    env.model.script({ status: 500, message: 'model crashed' }, [{ text: 'back' }])
    const session = env.session()
    await session.start()
    await session.prompt('go')
    const failed = await next(session, 'TurnEnded')
    expect(failed.outcome).toBe('failed')
    expect(session.since().some(({ event }) => event.type === 'Error')).toBe(true)

    await session.prompt('again')
    expect((await next(session, 'TurnEnded', failed.seq)).outcome).toBe('done')
  })

  it('fails the turn when the stream drops', async () => {
    env.model.script([{ text: 'half' }, { drop: true }])
    const session = env.session()
    await session.start()
    await session.prompt('go')
    expect((await next(session, 'TurnEnded')).outcome).toBe('failed')
    expect(session.status).toBe('idle')
  })

  it('refuses commands moka cannot do now', async () => {
    const session = env.session()
    await session.start()
    const error = await session.prompt('').catch((error: unknown) => error)
    expect(error).toBeInstanceOf(RpcError)
    expect((error as RpcError).code).toBe(-32602)
  })

  it('marks a session crashed when moka dies', async () => {
    const session = env.session()
    await session.start()
    const crashed = new Promise<void>((resolve) =>
      session.on('status', (status) => status === 'crashed' && resolve()),
    )
    process.kill(pidOf(session), 'SIGKILL')
    await crashed
    await expect(session.prompt('hello?')).rejects.toThrow('moka is not running')
  })

  it('keeps the steps before moka died, the running call answered', async () => {
    const file = join(env.root, 'crashed.json')
    env.model.script([{ reasoning: 'thinking' }, { text: 'looking' }, { tool: 'bash', args: { command: 'sleep 5' }, id: 'c1' }])
    const session = env.session({ save: file, settings: { role: 'asker' } })
    await session.start()
    await session.prompt('go')
    await session.approve((await next(session, 'PermissionRequest')).id)
    await next(session, 'ToolStarted')
    // moka saves at each step: the call it runs is answered "interrupted" in the file.
    await vi.waitFor(() => {
      const data = JSON.parse(readFileSync(file, 'utf8')) as { history: { content: string }[] }
      expect(data.history.at(-1)?.content).toContain('[INTERRUPTED]')
    })
    const crashed = new Promise<void>((resolve) =>
      session.on('status', (status) => status === 'crashed' && resolve()),
    )
    process.kill(pidOf(session), 'SIGKILL')
    await crashed

    const events = (await env.moka.replay(file))!
    expect(events).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'User', text: 'go' }),
      expect.objectContaining({ type: 'Reasoning', text: 'thinking' }),
      expect.objectContaining({ type: 'Token', text: 'looking' }),
      expect.objectContaining({ type: 'ToolResult', id: 'c1', outcome: 'stopped' }),
    ]))
  })

  it('closes cleanly before any turn', async () => {
    const file = join(env.root, 'empty.json')
    const session = env.session({ save: file })
    await session.start()
    expect(await session.close()).toBe(0)
    expect(existsSync(file)).toBe(true)
  })
})

describe('session races', () => {
  it('closing while starting stops cleanly without a Failure', async () => {
    const { session, children } = controlledSession(env.project)
    const starting = session.start()
    const outcome = starting.catch((error: unknown) => error)
    await vi.waitFor(() => expect(session.status).toBe('starting'))

    const closing = session.close()
    expect(session.status).toBe('starting')
    children[0]!.emit('close', 0, null)

    expect(await outcome).toBeInstanceOf(StartError)
    expect(await closing).toBe(0)
    expect(session.status).toBe('stopped')
    expect(session.since().some(({ event }) => event.type === 'Failure')).toBe(false)
  })

  it('start waits for a pending close before spawning another moka', async () => {
    const { session, children, spawn } = controlledSession(env.project)
    const starting = session.start()
    await vi.waitFor(() => expect(children).toHaveLength(1))
    ready(children[0]!)
    await starting

    const closing = session.close()
    const restarting = session.start()
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(spawn).toHaveBeenCalledTimes(1)
    children[0]!.emit('close', 0, null)
    expect(await closing).toBe(0)

    await vi.waitFor(() => expect(spawn).toHaveBeenCalledTimes(2))
    ready(children[1]!)
    await restarting
    expect(session.status).toBe('idle')
    await closeChild(session, children[1]!)
  })

  it('a synchronous TurnEnded is not overwritten by the prompt continuation', async () => {
    const { session, children } = controlledSession(env.project)
    const starting = session.start()
    await vi.waitFor(() => expect(children).toHaveLength(1))
    ready(children[0]!)
    await starting
    const child = children[0]!

    const prompting = session.prompt('go')
    child.stdout.write(
      line({ jsonrpc: '2.0', id: 1, result: { steered: false } }) +
        line({ jsonrpc: '2.0', method: 'event', params: { v: EVENT_SCHEMA, type: 'Start' } }) +
        line({ jsonrpc: '2.0', method: 'event', params: { v: EVENT_SCHEMA, type: 'TurnEnded', outcome: 'done' } }),
    )

    expect(await prompting).toEqual({ steered: false })
    expect(session.status).toBe('idle')
    await closeChild(session, child)
  })

  it('reset clears the last turn outcome', async () => {
    const { session, children } = controlledSession(env.project)
    const starting = session.start()
    await vi.waitFor(() => expect(children).toHaveLength(1))
    ready(children[0]!)
    await starting
    const child = children[0]!
    sendEvent(child, { v: EVENT_SCHEMA, type: 'TurnEnded', outcome: 'done' })
    await vi.waitFor(() => expect(session.lastOutcome).toBe('done'))

    session.reset([])
    expect(session.lastOutcome).toBeUndefined()
    await closeChild(session, child)
  })

  it('escalates from SIGTERM to SIGKILL three seconds later', async () => {
    const { session, children } = controlledSession(env.project)
    const starting = session.start()
    await vi.waitFor(() => expect(children).toHaveLength(1))
    ready(children[0]!)
    await starting
    const child = children[0]!
    vi.useFakeTimers()

    const closing = session.close()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(child.kill).toHaveBeenCalledWith('SIGTERM')
    await vi.advanceTimersByTimeAsync(3_000)
    expect(child.kill).toHaveBeenCalledWith('SIGKILL')
    child.emit('close', 0, null)
    expect(await closing).toBe(0)
  })
})

describe('RPC connections', () => {
  it('rejects new requests after end', async () => {
    const child = fakeChild()
    const rpc = new RpcConnection(child, () => {})
    rpc.end()
    await expect(rpc.request('later')).rejects.toThrow('moka exited before answering')
    child.emit('close', 0, null)
  })

  it('rejects a non-object JSON-RPC error payload', async () => {
    const child = fakeChild()
    const rpc = new RpcConnection(child, () => {})
    const request = rpc.request('bad')
    child.stdout.write(line({ jsonrpc: '2.0', id: 1, error: 'bad' }))
    await expect(request).rejects.toMatchObject({ name: 'RpcError', code: 0, message: 'bad' })
    rpc.end()
    child.emit('close', 0, null)
  })
})

/** The moka process id, read through the session's child (test only). */
function pidOf(session: object): number {
  const child = (session as { child?: { pid?: number } }).child
  if (!child?.pid) throw new Error('no moka process')
  return child.pid
}

type FakeChild = ChildProcessWithoutNullStreams & {
  stdout: PassThrough
  stderr: PassThrough
  stdin: PassThrough
}

function controlledSession(cwd: string): {
  session: Session
  children: FakeChild[]
  spawn: ReturnType<typeof vi.spyOn>
} {
  const children: FakeChild[] = []
  const moka = new Moka({ command: [process.execPath] })
  vi.spyOn(moka, 'ready').mockImplementation(() => Promise.resolve())
  const spawn = vi.spyOn(moka, 'spawn').mockImplementation(() => {
    const child = fakeChild()
    children.push(child)
    return child
  })
  return { session: new Session({ moka, cwd }), children, spawn }
}

function fakeChild(): FakeChild {
  return Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    stdin: new PassThrough(),
    kill: vi.fn(),
  }) as unknown as FakeChild
}

function line(message: unknown): string {
  return JSON.stringify(message) + '\n'
}

function sendEvent(child: FakeChild, event: Record<string, unknown>): void {
  child.stdout.write(line({ jsonrpc: '2.0', method: 'event', params: event }))
}

function ready(child: FakeChild): void {
  sendEvent(child, { v: EVENT_SCHEMA, type: 'Ready', protocol: PROTOCOL, moka: 'fake' })
}

async function closeChild(session: Session, child: FakeChild): Promise<void> {
  const closing = session.close()
  child.emit('close', 0, null)
  await closing
}
