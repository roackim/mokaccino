/** The core: projects, sessions on disk, moka started on the first message, quit and resume. */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Core, MAX_PROMPT } from '../src/core/core'
import type { Numbered, Status } from '../src/shared'
import { SETUP_ROLE, writeSetupRole } from '../src/core/setup-role'
import { MODEL } from './fake-model'
import { mokaEnv, type MokaEnv } from './moka-env'

let env: MokaEnv
let cores: Core[]

beforeEach(async () => {
  env = await mokaEnv()
  cores = []
})

afterEach(async () => {
  await Promise.all(cores.map((core) => core.close()))
  await env.dispose()
})

const settings = { server: 'fake', model: MODEL, role: 'chat', sandbox: null }

/** A core on the test's state folder, loaded from disk (a new one = the app reopened). */
async function open(): Promise<Core> {
  const core = new Core({ moka: env.moka, stateDir: join(env.root, 'mokaccino') })
  cores.push(core)
  await core.load()
  return core
}

function turnEnded(core: Core, id: string): Promise<void> {
  return new Promise((resolve) =>
    core.on('event', (from, { event }) => from === id && event.type === 'TurnEnded' && resolve()),
  )
}

describe('projects', () => {
  it('are kept, once each, until removed', async () => {
    const core = await open()
    await expect(core.addProject('relative/path')).rejects.toThrow('absolute')
    await core.addProject(env.project)
    await core.addProject(env.project)
    expect(core.projects()).toEqual([{ host: 'local', path: env.project }])
    expect((await open()).projects()).toEqual([{ host: 'local', path: env.project }])

    await core.removeProject(env.project)
    expect((await open()).projects()).toEqual([])
  })

  it('show their files with no session, and only theirs', async () => {
    const core = await open()
    await core.addProject(env.project)
    writeFileSync(join(env.project, 'notes.md'), '# notes\n')
    const project = { host: 'local', path: env.project }
    expect((await core.folder(project, '')).map((entry) => entry.name)).toContain('notes.md')
    expect(Buffer.from((await core.bytes(project, 'notes.md')).data!, 'base64').toString()).toBe('# notes\n')
    expect(await core.change(project, { op: 'create', path: 'new.txt', dir: false })).toBe('new.txt')
    expect(await core.git(project)).toBeNull()
    expect(core.list()).toEqual([])
    await expect(core.folder({ host: 'local', path: env.root }, '')).rejects.toThrow('no such project')
    await expect(core.folder({ host: 'elsewhere', path: env.project }, '')).rejects.toThrow('no such project')
  })

  it('list their files with no session, and no moka', async () => {
    const core = await open()
    await core.addProject(env.project)
    writeFileSync(join(env.project, 'notes.md'), '# notes\n')
    const project = { host: 'local', path: env.project }
    expect(await core.files(project)).toContain('notes.md')
    expect(core.list()).toEqual([])
    await expect(core.files({ host: 'local', path: env.root })).rejects.toThrow('no such project')
  })
})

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

describe('the core', () => {
  it('refuses what it cannot check', async () => {
    const core = await open()
    await expect(core.create(env.project, settings)).rejects.toThrow('no such project')
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    await expect(core.prompt('nope', 'hi')).rejects.toThrow('no such session')
    await expect(core.prompt(id, '  ')).rejects.toThrow('empty message')
    await expect(core.since('nope', 0)).rejects.toThrow('no such session')
    await expect(core.approve(id, 'c1')).rejects.toThrow('no such tool call')
    await expect(core.answer(id, { q1: { choices: 'b' } })).rejects.toThrow('bad answers')
    await expect(core.answer(id, ['b'])).rejects.toThrow('bad answers')
    await expect(core.answer(id, null)).rejects.toThrow('no question waits')
  })
})

describe('deleting a session', () => {
  it('stops its moka, removes its files, and keeps it gone after reopening', async () => {
    env.model.script([{ text: 'slow ' }, { wait: 3000 }, { text: 'never seen' }])
    const core = await open()
    await core.addProject(env.project)
    const kept = await core.create(env.project, settings)
    const { id } = await core.create(env.project, settings)
    const removed = new Promise((resolve) => core.on('removed', (...args) => resolve(args)))
    await core.prompt(id, 'start something')
    await vi.waitFor(() => expect(core.list().find((info) => info.id === id)?.status).toBe('running'))

    await core.delete(id)
    expect(await removed).toEqual([id, 'deleted'])
    expect(existsSync(join(env.root, 'mokaccino', 'sessions', id))).toBe(false)
    expect(core.list().map((info) => info.id)).toEqual([kept.id])
    await expect(core.since(id, 0)).rejects.toThrow('no such session')
    expect((await open()).list().map((info) => info.id)).not.toContain(id)
  })
})

describe('an empty session', () => {
  it('is not written until its first message, and does not come back after reopening', async () => {
    env.model.script([{ text: 'hi' }])
    const core = await open()
    await core.addProject(env.project)
    const empty = await core.create(env.project, settings)
    await core.rename(empty.id, 'named but empty')
    const used = await core.create(env.project, settings)
    expect(existsSync(join(env.root, 'mokaccino', 'sessions', empty.id))).toBe(false)

    const ended = turnEnded(core, used.id)
    await core.prompt(used.id, 'hello')
    await ended
    expect(existsSync(join(env.root, 'mokaccino', 'sessions', used.id, 'session.json'))).toBe(true)
    expect((await open()).list().map((info) => info.id)).toEqual([used.id])
  })

  it('left on disk by an older version is removed on load', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    const folder = join(env.root, 'mokaccino', 'sessions', 'old-empty')
    mkdirSync(folder, { recursive: true })
    const now = new Date().toISOString()
    writeFileSync(join(folder, 'session.json'), JSON.stringify({ project: { host: 'local', path: env.project }, settings: {}, created: now, updated: now }))
    const core = await open()
    expect(core.list()).toEqual([])
    expect(existsSync(folder)).toBe(false)
  })
})

describe('the activity of a turn', () => {
  it('follows thinking, tools and writing, and clears when the turn ends', async () => {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(env.project, 'a.txt'), 'hello')
    env.model.script(
      [{ reasoning: 'look first' }, { tool: 'read', args: { path: 'a.txt' }, id: 'r1' }],
      [{ text: 'It says hello.' }],
    )
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, { ...settings, role: 'asker' })
    const seen: string[] = []
    core.on('session', (info) => {
      const now = info.activity ? (info.activity.doing === 'tool' ? `tool:${info.activity.tool}` : info.activity.doing) : 'none'
      if (info.id === id && seen.at(-1) !== now) seen.push(now)
    })
    const ended = turnEnded(core, id)
    await core.prompt(id, 'what is in a.txt?')
    await ended
    expect(seen).toEqual(['none', 'thinking', 'tool:read', 'thinking', 'writing', 'none'])
  })
})

describe('attention', () => {
  it('calls the user for a session they are not looking at, until they look', async () => {
    env.model.script(
      [{ tool: 'bash', args: { command: 'echo hi' }, id: 'b1' }],
      [{ text: 'Ran it.' }],
      [{ text: 'Again.' }],
    )
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, { ...settings, role: 'asker' })
    const calls: string[] = []
    core.on('attention', (info, why) => info.id === id && calls.push(why))
    const asked = new Promise<void>((resolve) => core.on('attention', (_, why) => why === 'approval' && resolve()))

    let ended = turnEnded(core, id)
    await core.prompt(id, 'run echo')
    await asked
    expect(core.needsYou().map((info) => info.id)).toEqual([id])
    await core.approve(id, 'b1')
    await ended
    expect(calls).toEqual(['approval', 'done'])
    expect(core.needsYou()).toMatchObject([{ id, unseen: true }])

    // Looked at: seen, and no calling while it stays on screen.
    core.view(id)
    expect(core.needsYou()).toEqual([])
    ended = turnEnded(core, id)
    await core.prompt(id, 'again')
    await ended
    expect(calls).toEqual(['approval', 'done'])
    expect(core.list()[0]!.unseen).toBe(false)
  })
})

describe('files', () => {
  it('lists the project for the @ picker, starting moka if needed', async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    mkdirSync(join(env.project, 'src'))
    writeFileSync(join(env.project, 'src', 'main.ts'), '')
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    const files = await core.files(id)
    expect(files).toEqual(expect.arrayContaining(['src/', 'src/main.ts']))
    expect(core.list()[0]!.status).toBe('idle')
  })
})

describe('a past session read back', () => {
  it('calls no one and keeps its date: its events are history', async () => {
    env.model.script([{ text: 'one' }], [{ text: 'two' }])
    const first = await open()
    await first.addProject(env.project)
    const { id } = await first.create(env.project, settings)
    first.view(id)
    for (const message of ['a', 'b']) {
      const ended = turnEnded(first, id)
      await first.prompt(id, message)
      await ended
    }
    await first.close()

    const reopened = await open()
    const updated = reopened.list()[0]!.updated
    const calls: string[] = []
    reopened.on('attention', (_, why) => calls.push(why))
    const past = await reopened.since(id, 0)
    expect(past.filter(({ event }) => event.type === 'TurnEnded')).toHaveLength(2)
    // Nothing must come: a bounded wait (no event says "none came").
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(calls).toEqual([])
    expect(reopened.list()[0]!.updated).toBe(updated)
    expect(reopened.list()[0]!.unseen).toBe(false)
  })
})

describe('seen', () => {
  it('a turn ended out of sight stays new across a restart, until looked at', async () => {
    env.model.script([{ text: 'one' }])
    const first = await open()
    await first.addProject(env.project)
    const { id } = await first.create(env.project, settings)
    expect(first.list()[0]!.unseen).toBe(false)
    const ended = turnEnded(first, id)
    await first.prompt(id, 'a')
    await ended
    await first.close()

    const second = await open()
    expect(second.list()[0]!.unseen).toBe(true)
    second.view(id)
    expect(second.list()[0]!.unseen).toBe(false)
    await second.close()

    const third = await open()
    expect(third.list()[0]!.unseen).toBe(false)
  })
})

describe('editing', () => {
  it('a sent message cuts what followed and sends the new text', async () => {
    env.model.script([{ text: 'one' }], [{ text: 'two' }], [{ text: 'two again' }])
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    for (const message of ['first', 'second']) {
      const ended = turnEnded(core, id)
      await core.prompt(id, message)
      await ended
    }
    const second = (await core.since(id, 0)).filter(({ event }) => event.type === 'Start' && event.role === 'user')[1]!
    const messageId = (second.event as { message_id: string }).message_id
    await core.edit(id, messageId, 'second, edited')
    // The cut conversation read back has its own TurnEnded: wait for the session itself.
    await vi.waitFor(() => expect(core.list()[0]!.status).toBe('idle'))
    const events = (await core.since(id, 0)).map(({ event }) => event)
    expect(events[0]).toMatchObject({ type: 'Reset' })
    const said = events.flatMap((event) => (event.type === 'User' || event.type === 'Token' ? [event.text] : []))
    expect(said).toEqual(['first', 'one', 'second, edited', 'two again'])
    expect(env.model.requests.at(-1)!.messages.filter((m) => m.role === 'user').map((m) => m.content)).toEqual([
      'first',
      'second, edited',
    ])
  })

  it('a form asked again: the answer and what followed go, the questions come back', async () => {
    env.model.script(
      [{ tool: 'ask', args: { question: 'Which?', options: ['a', 'b'] }, id: 'q1' }],
      [{ text: 'took it' }],
      [{ text: 'took it again' }],
    )
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, { ...settings, role: 'asker' })
    const asked = () =>
      new Promise<void>((resolve) => core.on('session', (info) => info.id === id && info.status === 'question' && resolve()))
    let waiting = asked()
    const ended = turnEnded(core, id)
    await core.prompt(id, 'go')
    await waiting
    await core.answer(id, { q1: { choices: ['a'], text: '' } })
    await ended
    await expect(core.redo(id, 'nope')).rejects.toThrow()

    waiting = asked()
    await core.redo(id, 'q1')
    await waiting
    await core.answer(id, { q1: { choices: ['b'], text: '' } })
    await vi.waitFor(() => expect(core.list()[0]!.status).toBe('idle'))
    const tokens = (await core.since(id, 0)).flatMap(({ event }) => (event.type === 'Token' ? [event.text] : []))
    expect(tokens).toEqual(['took it again'])
  })

  it('compacts on demand, between turns: the summary streams, the context is estimated again', async () => {
    env.model.script([{ text: 'one' }], [{ text: 'two' }], [{ text: 'the summary' }])
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    for (const message of ['first', 'second']) {
      const ended = turnEnded(core, id)
      await core.prompt(id, message)
      await ended
    }
    const ended = turnEnded(core, id)
    await core.compact(id)
    await ended
    const events = (await core.since(id, 0)).map(({ event }) => event)
    const from = events.findIndex((event) => event.type === 'CompactionStarted')
    expect(events.slice(from).map((event) => event.type)).toEqual(['CompactionStarted', 'CompactionText', 'Compacted', 'TurnEnded'])
    expect(events.find((event) => event.type === 'Compacted')).toMatchObject({ tokens: expect.any(Number) })
    expect(env.model.requests).toHaveLength(3)
  })
})

/** A tiny valid PNG (1×1, black), base64. */
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg=='

describe('images', () => {
  it('go with the message where their markers are, and come back when the session is read back', async () => {
    env.model.script([{ text: 'A black dot.' }])
    const first = await open()
    await first.addProject(env.project)
    const { id } = await first.create(env.project, settings)
    await expect(first.prompt(id, 'x [image #1]', [{ n: 1, name: 'a', mime: 'image/png', data: 'not base64!' }])).rejects.toThrow(
      'bad image',
    )
    const ended = turnEnded(first, id)
    await first.prompt(id, 'What is this? [image #2]', [
      { n: 1, name: 'dropped.png', mime: 'image/png', data: PNG },
      { n: 2, name: 'dot.png', mime: 'image/png', data: PNG },
    ])
    await ended
    const sent = env.model.requests.at(-1)!.messages.at(-1)!.content as unknown as { type: string; image_url?: { url: string } }[]
    expect(sent.map((part) => part.type)).toEqual(['text', 'image_url'])
    expect(sent[1]!.image_url!.url).toBe(`data:image/png;base64,${PNG}`)
    const live = (await first.since(id, 0)).find(({ event }) => event.type === 'User')!.event
    expect(live).toMatchObject({ type: 'User', images: [{ n: 2, name: 'dot.png' }] })
    await first.close()

    const reopened = await open()
    const user = (await reopened.since(id, 0)).find(({ event }) => event.type === 'User')!.event
    expect(user).toMatchObject({ type: 'User', images: [{ n: 2, name: 'dot.png', url: `data:image/png;base64,${PNG}` }] })
  })

  it('a read returned comes with its result, and back when the session is read back', async () => {
    const { writeFileSync } = await import('node:fs')
    writeFileSync(join(env.project, 'dot.png'), Buffer.from(PNG, 'base64'))
    env.model.script([{ tool: 'read', args: { path: 'dot.png' }, id: 'r1' }], [{ text: 'A dot.' }])
    const first = await open()
    await first.addProject(env.project)
    const { id } = await first.create(env.project, { ...settings, role: 'asker' })
    const ended = turnEnded(first, id)
    await first.prompt(id, 'look at dot.png')
    await ended
    const live = (await first.since(id, 0)).find(({ event }) => event.type === 'ToolResult')!.event
    expect(live).toMatchObject({ type: 'ToolResult', name: 'read', image: { name: 'dot.png', mime: 'image/png', data: PNG } })
    await first.close()

    const reopened = await open()
    const back = (await reopened.since(id, 0)).find(({ event }) => event.type === 'ToolResult')!.event
    expect(back).toMatchObject({ type: 'ToolResult', name: 'read', image: { name: 'dot.png', mime: 'image/png', data: PNG } })
  })
})

describe('new sessions', () => {
  it("start with moka's default model, then with the settings last picked", async () => {
    const core = await open()
    await core.addProject(env.project)
    const first = await core.create(env.project)
    expect(first.settings).toMatchObject({ server: 'fake', model: MODEL })
    await core.configure(first.id, { role: 'asker' })
    const second = await core.create(env.project)
    expect(second.settings).toMatchObject({ server: 'fake', model: MODEL, role: 'asker' })
    await core.close()
    const reopened = await open()
    expect((await reopened.create(env.project)).settings).toMatchObject({ role: 'asker' })
  })
})

describe("moka's config saved", () => {
  it('marks the running sessions until they restart; the conversation goes on', async () => {
    env.model.script([{ text: 'one' }], [{ text: 'two' }])
    const core = await open()
    await core.addProject(env.project)
    const running = await core.create(env.project, settings)
    const idle = await core.create(env.project, settings)
    const ended = turnEnded(core, running.id)
    await core.prompt(running.id, 'first')
    await ended

    core.configChanged()
    const info = (id: string) => core.list().find((item) => item.id === id)!
    expect(info(running.id).stale).toBe(true)
    // Not started: it reads the new config when it starts.
    expect(info(idle.id).stale).toBe(false)

    await core.restart(running.id)
    await vi.waitFor(() => expect(info(running.id).status).toBe('idle'))
    expect(info(running.id).stale).toBe(false)
    const again = turnEnded(core, running.id)
    await core.prompt(running.id, 'second')
    await again
    const users = (await core.since(running.id, 0)).filter(({ event }) => event.type === 'User')
    expect(users).toHaveLength(2)
  })
})

describe('settings changed', () => {
  it('as a turn starts: the session says it needs a restart, not the new settings silently ignored', async () => {
    env.model.script([{ text: 'one' }], [{ wait: 500 }, { text: 'two' }])
    const core = await open()
    await core.addProject(env.project)
    const { id } = await core.create(env.project, settings)
    const ended = turnEnded(core, id)
    await core.prompt(id, 'first')
    await ended
    const info = () => core.list().find((item) => item.id === id)!
    expect(info()).toMatchObject({ status: 'idle', stale: false })
    // The settings are being saved (two writes) when the next message starts a turn.
    const configured = core.configure(id, { effort: 'high' })
    const again = turnEnded(core, id)
    await core.prompt(id, 'second')
    await configured
    expect(info().settings.effort).toBe('high')
    expect(info().stale).toBe(true)
    await again
    // The message was answered: no restart cut it.
    expect(env.model.requests).toHaveLength(2)
  })
})

describe("a project's sandbox", () => {
  it('is the first one a session of it runs in, never changed after', async () => {
    const sandboxes = join(env.moka.env['MOKA_CONFIG_DIR']!, 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    for (const name of ['wrap', 'other']) writeFileSync(join(sandboxes, `${name}.toml`), 'type = "bubblewrap"\n')
    env.model.script([{ text: 'one' }, { text: 'two' }, { text: 'three' }])
    const core = await open()
    await core.addProject(env.project)
    const run = async (sandbox: string | null) => {
      const { id } = await core.create(env.project, { ...settings, sandbox })
      const ended = turnEnded(core, id)
      await core.prompt(id, 'hi')
      await ended
    }
    // On the host: the project keeps none (git runs bare, as the agent).
    await run(null)
    expect(await env.moka.projectSandbox(env.project)).toBeNull()
    await run('wrap')
    expect(await env.moka.projectSandbox(env.project)).toBe('wrap')
    await run('other')
    expect(await env.moka.projectSandbox(env.project)).toBe('wrap')
    // A new chat starts in it, unless told otherwise.
    const project = { host: 'local', path: env.project }
    const { server, model, role } = settings
    expect((await core.create(env.project, { server, model, role })).settings.sandbox).toBe('wrap')
    expect((await core.create(env.project, settings)).settings.sandbox).toBeNull()
    // Chosen in the window.
    await core.setProjectSandbox(project, 'other')
    expect(await core.projectSandbox(project)).toBe('other')
    await core.setProjectSandbox(project, null)
    expect(await core.projectSandbox(project)).toBeNull()
    await expect(core.setProjectSandbox(project, 'nope')).rejects.toThrow('unknown sandbox "nope"')
  })
})

describe('sandbox setup', () => {
  /** A core whose setup role goes in the test's moka config, as main writes it. */
  async function setupCore(): Promise<Core> {
    const folder = env.moka.env['MOKA_CONFIG_DIR']!
    const core = new Core({
      moka: env.moka,
      stateDir: join(env.root, 'mokaccino'),
      prepareSetup: () => writeSetupRole(folder),
    })
    cores.push(core)
    await core.load()
    await core.addProject(env.project)
    return core
  }

  it('runs its own hidden role, fixed, on the host, and keeps the last settings', async () => {
    const core = await setupCore()
    const from = await core.create(env.project, settings)
    await core.configure(from.id, { role: 'asker' })
    const setup = await core.createSetup(from.id, 'box')
    expect(setup.settings).toMatchObject({ server: 'fake', model: MODEL, role: SETUP_ROLE, sandbox: null })
    expect(setup.setup).toEqual({ origin: from.id, sandbox: 'box', changes: [] })
    // moka lists it nowhere: not a mode to pick.
    const { items } = await core.choices(from.id, 'roles')
    expect(items.map((item) => (item as { name: string }).name)).not.toContain(SETUP_ROLE)
    await expect(core.configure(setup.id, { role: 'chat' })).rejects.toThrow('fixed')
    await expect(core.configure(setup.id, { sandbox: 'box' })).rejects.toThrow('fixed')
    // Its model changes; the next session still starts as the user left it.
    await core.configure(setup.id, { effort: 'high' })
    expect((await core.create(env.project)).settings).toMatchObject({ role: 'asker', effort: 'high' })

    // moka starts with it: its prompt is the system prompt, with the real folder.
    env.model.script([{ text: 'Which backend?' }])
    const ended = turnEnded(core, setup.id)
    await core.prompt(setup.id, 'a sandbox for python')
    await ended
    const system = JSON.stringify(env.model.requests.at(-1)?.messages[0])
    expect(system).toContain('setting up sandboxes')
    expect(system).toContain(env.moka.env['MOKA_CONFIG_DIR'])
  })

  it('starts from a project with no session: the last model, no session to use it in', async () => {
    const core = await setupCore()
    const setup = await core.createSetup({ host: 'local', path: env.project })
    expect(setup.settings).toMatchObject({ server: 'fake', model: MODEL, role: SETUP_ROLE, sandbox: null })
    expect(setup.setup).toEqual({ changes: [] })
    await expect(core.createSetup({ host: 'local', path: '/elsewhere' })).rejects.toThrow('no such project')
  })

  it('shows what a turn made, and uses it in the session it came from', async () => {
    const core = await setupCore()
    const from = await core.create(env.project, settings)
    const setup = await core.createSetup(from.id)
    const file = join(env.moka.env['MOKA_CONFIG_DIR']!, 'sandboxes', 'box.toml')
    env.model.script(
      [{ tool: 'write', args: { path: file, content: 'type = "bubblewrap"\ndescription = "A test box"\n' }, id: 'w1' }],
      [{ text: 'Ready.' }],
    )
    core.on('session', (info) => info.id === setup.id && info.status === 'approval' && void core.approve(info.id, 'w1').catch(() => {}))
    await core.prompt(setup.id, 'a bubblewrap box')
    await vi.waitFor(
      () => {
        const info = core.list().find((one) => one.id === setup.id)
        expect(info?.setup?.changes).toEqual([
          { name: 'box', type: 'bubblewrap', description: 'A test box', built: null, host: 'local', problems: [] },
        ])
      },
      { timeout: 10000 },
    )

    // A turn that changes nothing keeps the card.
    env.model.script([{ text: 'Nothing to do.' }])
    const quiet = turnEnded(core, setup.id)
    await core.prompt(setup.id, 'thanks')
    await quiet
    // The turn's end is read after it (sandboxes compared): a bounded wait, as nothing says it found none.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(core.list().find((one) => one.id === setup.id)?.setup?.changes).toHaveLength(1)

    expect(await core.useSandbox(setup.id, 'box')).toBe(from.id)
    expect(core.list().find((one) => one.id === from.id)?.settings.sandbox).toBe('box')
    // Kept across a restart of the app.
    expect((await open()).list().find((one) => one.id === setup.id)?.setup?.changes[0]?.name).toBe('box')
  })

  it('marks the session using a sandbox it changed, and restarts it with the change', async () => {
    const core = await setupCore()
    const folder = env.moka.env['MOKA_CONFIG_DIR']!
    mkdirSync(join(folder, 'sandboxes'), { recursive: true })
    const file = join(folder, 'sandboxes', 'box.toml')
    writeFileSync(file, 'type = "bubblewrap"\n')
    const from = await core.create(env.project, settings)
    await core.configure(from.id, { sandbox: 'box' })
    env.model.script([{ text: 'hi' }])
    const first = turnEnded(core, from.id)
    await core.prompt(from.id, 'hello')
    await first
    const other = await core.create(env.project, settings)
    env.model.script([{ text: 'hi' }])
    const second = turnEnded(core, other.id)
    await core.prompt(other.id, 'hello')
    await second

    const setup = await core.createSetup(from.id, 'box')
    env.model.script(
      [{ tool: 'write', args: { path: file, content: 'type = "bubblewrap"\nnetwork = true\n' }, id: 'w1' }],
      [{ text: 'Network on.' }],
    )
    core.on('session', (info) => info.id === setup.id && info.status === 'approval' && void core.approve(info.id, 'w1').catch(() => {}))
    await core.prompt(setup.id, 'turn the network on')
    await vi.waitFor(() => expect(core.list().find((one) => one.id === from.id)?.stale).toBe(true), { timeout: 10000 })
    // A session without it is left alone; the setup session too.
    expect(core.list().find((one) => one.id === other.id)?.stale).toBe(false)
    expect(core.list().find((one) => one.id === setup.id)?.stale).toBe(false)
    expect(core.list().find((one) => one.id === setup.id)?.setup?.changes).toEqual([
      { name: 'box', type: 'bubblewrap', description: null, built: null, host: 'local', problems: [] },
    ])

    // "Restart it with it": the same sandbox, a new moka.
    expect(await core.useSandbox(setup.id, 'box')).toBe(from.id)
    await vi.waitFor(() => {
      const info = core.list().find((one) => one.id === from.id)
      expect(info?.status).toBe('idle')
      expect(info?.stale).toBe(false)
    })
  })

  it('names what moka finds wrong in a sandbox file', async () => {
    const core = await setupCore()
    const from = await core.create(env.project, settings)
    const setup = await core.createSetup(from.id)
    const file = join(env.moka.env['MOKA_CONFIG_DIR']!, 'sandboxes', 'bad.toml')
    env.model.script([{ tool: 'write', args: { path: file, content: 'type = "nope"\n' }, id: 'w1' }], [{ text: 'Done.' }])
    core.on('session', (info) => info.id === setup.id && info.status === 'approval' && void core.approve(info.id, 'w1').catch(() => {}))
    await core.prompt(setup.id, 'make one')
    await vi.waitFor(
      () => {
        const change = core.list().find((one) => one.id === setup.id)?.setup?.changes[0]
        expect(change?.name).toBe('bad')
        expect(change?.problems.length).toBeGreaterThan(0)
      },
      { timeout: 10000 },
    )
  })
})
