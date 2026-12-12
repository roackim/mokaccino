/**
 * The core driving a real `moka serve` against the fake model: one session,
 * its event stream, prompt, stop and steer, saving and loading, failures.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RpcError } from '../src/core/rpc'
import { Moka } from '../src/core/moka'
import { Session, StartError, type Status } from '../src/core/session'
import { MODEL } from './fake-model'
import { mokaEnv, next, tokens, type MokaEnv } from './moka-env'

let env: MokaEnv

beforeEach(async () => {
  env = await mokaEnv()
})

afterEach(async () => {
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

/** The moka process id, read through the session's child (test only). */
function pidOf(session: object): number {
  const child = (session as { child?: { pid?: number } }).child
  if (!child?.pid) throw new Error('no moka process')
  return child.pid
}
