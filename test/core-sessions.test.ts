/** The core's sessions: moka started on the first message, in parallel, quit and resume. */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { MAX_PROMPT } from '../src/core/core'
import type { Numbered, Status } from '../src/shared'
import { MODEL } from './fake-model'
import { env, open, settings, turnEnded, useCore } from './core-env'

useCore()

describe('sessions', () => {
  it('start moka on the first message, which is numbered first', async () => {
    env.model.script([{ text: 'hello' }])
    const core = await open()
    await core.addProject(env.project)
    const { id, status } = await core.create(env.project, settings)
    expect(status).toBe('stopped')
    const statuses: Status[] = []
    core.on('session', (info) => info.id === id && statuses.at(-1) !== info.status && statuses.push(info.status))

    const ended = turnEnded(core, id)
    await core.prompt(id, 'Fix the flaky login test\nIt fails on CI')
    await ended
    const types = (await core.since(id, 0)).map(({ event }) => event.type)
    expect(types.slice(0, 2)).toEqual(['Ready', 'User'])
    expect(statuses).toEqual(['starting', 'idle', 'running', 'idle'])
    expect(core.list()).toMatchObject([
      { id, project: { host: 'local', path: env.project }, title: 'Chat #1', status: 'idle', lastOutcome: 'done' },
    ])
    // Saved just after the turn ends.
    await vi.waitFor(() => {
      const meta = JSON.parse(readFileSync(join(env.root, 'mokaccino', 'sessions', id, 'session.json'), 'utf8'))
      expect(meta).toMatchObject({ number: 1, lastOutcome: 'done', settings: { model: MODEL } })
    })
  })

  it('survive quitting: reopen, read the past, resume with --load', async () => {
    env.model.script([{ reasoning: 'hmm' }, { text: 'The answer is 42.' }], [{ text: 'You asked about 42.' }])
    const first = await open()
    await first.addProject(env.project)
    const { id } = await first.create(env.project, settings)
    const ended = turnEnded(first, id)
    await first.prompt(id, 'What is the answer?')
    await ended
    await first.rename(id, 'The answer')
    await first.close()
    expect(existsSync(first.conversation(id))).toBe(true)

    // The app reopens: the session is there, its moka is not running.
    const second = await open()
    expect(second.list()).toMatchObject([{ id, title: 'The answer', status: 'stopped', lastOutcome: 'done' }])
    const past = await second.since(id, 0)
    expect(past.map(({ event }) => event.type)).toEqual([
      'User',
      'Start', // the user message's id, as moka sends it live
      'Start',
      'Reasoning',
      'Token',
      'TurnEnded',
      'ContextEstimate',
      'Restored', // what ran in the background then is gone
    ])
    expect(past[1]?.event).toMatchObject({ type: 'Start', role: 'user' })
    expect(past[4]?.event).toMatchObject({ type: 'Token', text: 'The answer is 42.' })

    const resumed = turnEnded(second, id)
    await second.prompt(id, 'And what did I ask?')
    await resumed
    const contents = env.model.requests.at(-1)!.messages.map((message) => message.content)
    expect(contents).toEqual(expect.arrayContaining(['What is the answer?', 'The answer is 42.', 'And what did I ask?']))
    const live = await second.since(id, past.at(-1)!.seq)
    expect(live[0]?.event.type).toBe('Ready')
    expect(second.list()[0]?.title).toBe('The answer')
  })

  it('start over on a reset: the conversation gone, the settings and title kept', async () => {
    env.model.script([{ text: 'The answer is 42.' }], [{ text: 'Hello again.' }])
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    let ended = turnEnded(core, id)
    await core.prompt(id, 'What is the answer?')
    await ended
    await core.rename(id, 'Mine')
    await core.reset(id)
    expect(existsSync(core.conversation(id))).toBe(false)
    expect((await core.since(id, 0)).at(-1)?.event.type).toBe('Reset')
    expect(core.list()).toMatchObject([{ id, title: 'Mine', status: 'stopped' }])
    // The next message starts moka afresh: it knows nothing of the first.
    ended = turnEnded(core, id)
    await core.prompt(id, 'Hi')
    await ended
    const after = (await core.since(id, 0)).map(({ event }) => event)
    const users = after.slice(after.findLastIndex((event) => event.type === 'Reset')).filter((event) => event.type === 'User')
    expect(users.map((event) => event.type === 'User' && event.text)).toEqual(['Hi'])
    expect(env.model.requests.at(-1)!.messages.map((message) => message.content)).not.toContain('What is the answer?')
  })

  it('run in parallel, in different projects', async () => {
    const other = join(env.root, 'other')
    ;(await import('node:fs')).mkdirSync(other)
    env.model.script([{ text: 'slow ' }, { wait: 3000 }, { text: 'done' }], [{ text: 'quick' }])
    const core = await open()
    await core.addProject(env.project)
    await core.addProject(other)
    const slow = await core.create(env.project, settings)
    const quick = await core.create(other, settings)

    const slowEnded = turnEnded(core, slow.id)
    await core.prompt(slow.id, 'take your time')
    await vi.waitFor(() => expect(core.list().find((info) => info.id === slow.id)?.status).toBe('running'))
    const quickEnded = turnEnded(core, quick.id)
    await core.prompt(quick.id, 'be fast')
    await quickEnded
    // The quick one finished while the slow one still runs.
    expect(core.list().find((info) => info.id === slow.id)?.status).toBe('running')
    await slowEnded
    expect(core.list().map((info) => info.lastOutcome)).toEqual(['done', 'done'])
  })

  it('are "Chat #n" in their project, for good, back to it when the title is cleared', async () => {
    env.model.script([{ text: 'ok' }])
    const core = await open()
    await core.addProject(env.project)
    const { id, title } = await core.create(env.project, settings)
    expect(title).toBe('Chat #1')
    const ended = turnEnded(core, id)
    await core.prompt(id, 'first words')
    await ended
    const titleOf = (one: string) => core.list().find((session) => session.id === one)?.title
    expect(titleOf(id)).toBe('Chat #1')
    const second = await core.create(env.project, settings)
    expect(second.title).toBe('Chat #2')
    await core.delete(id)
    expect((await core.create(env.project, settings)).title).toBe('Chat #3')
    await core.rename(second.id, 'named')
    expect(titleOf(second.id)).toBe('named')
    await core.rename(second.id, '  ')
    expect(titleOf(second.id)).toBe('Chat #2')
  })

  it('of a removed project are hidden and stopped, and come back with it', async () => {
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    await core.removeProject(env.project)
    expect(core.list()).toEqual([])
    await core.addProject(env.project)
    expect(core.list().map((info) => info.id)).toEqual([id])
  })

  it('of a deleted project are deleted for good, its folder kept', async () => {
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    await core.deleteProject(env.project)
    expect(core.projects()).toEqual([])
    // Gone from disk too: a fresh start finds nothing when the project comes back.
    const again = await open()
    await again.addProject(env.project)
    expect(again.list().map((info) => info.id)).not.toContain(id)
    expect(existsSync(env.project)).toBe(true)
  })

  it('put a failed start in their events', async () => {
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, { ...settings, model: 'missing' })
    const events: Numbered[] = []
    core.on('event', (_id, numbered) => events.push(numbered))
    // Refused, so the window puts the message back.
    await expect(core.prompt(id, 'hi')).rejects.toThrow('not sent: moka could not start')
    expect(events.map(({ event }) => event.type)).toEqual(['Failure'])
    expect(core.list()[0]?.status).toBe('crashed')
    // A failed first message does not leave an empty session saved on disk.
    expect(existsSync(join(env.root, 'mokaccino', 'sessions', id, 'session.json'))).toBe(false)
    // compact and redo surface the same start failure instead of succeeding silently.
    await expect(core.compact(id)).rejects.toThrow('not sent: moka could not start')
    await expect(core.redo(id, 'call-1')).rejects.toThrow('not sent: moka could not start')
  })

  it('serializes concurrent operations on the same session', async () => {
    env.model.script([{ text: 'one' }])
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    const ended = turnEnded(core, id)
    // prompt starts moka and kicks off the turn; reset waits behind it and then sees the running turn.
    const [prompted, reset] = await Promise.allSettled([core.prompt(id, 'hello'), core.reset(id)])
    expect(prompted.status).toBe('fulfilled')
    expect(reset.status).toBe('rejected')
    if (reset.status === 'rejected') expect((reset.reason as Error).message).toContain('between turns')
    await ended
    // Once the turn finishes, reset succeeds cleanly.
    await core.reset(id)
    expect(await core.since(id, 0)).toEqual([{ seq: expect.any(Number), at: expect.any(Number), event: { v: 1, type: 'Reset' } }])
  })

  it('check an edited message before cutting the history', async () => {
    env.model.script([{ text: 'one' }])
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    const ended = turnEnded(core, id)
    await core.prompt(id, 'first')
    await ended
    const start = (await core.since(id, 0)).find(({ event }) => event.type === 'Start' && event.role === 'user')!
    const first = (start.event as { message_id: string }).message_id
    const before = (await core.since(id, 0)).length
    await expect(core.edit(id, first, 'x'.repeat(MAX_PROMPT + 1))).rejects.toThrow('message too long')
    await expect(core.edit(id, first, 'look [image #1]', [{ n: 1, name: 'a.png', mime: 'image/png', data: '!' }])).rejects.toThrow('bad image')
    expect((await core.since(id, 0)).length).toBe(before)
    expect(JSON.stringify(await core.since(id, 0))).toContain('one')
  })
})
