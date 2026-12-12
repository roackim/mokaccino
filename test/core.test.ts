/** The core: projects, sessions on disk, editing, images, settings changed. */
import { existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { WORKTREE } from '../src/shared'
import { MODEL } from './fake-model'
import { env, open, settings, turnEnded, useCore } from './core-env'

useCore()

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

describe('history', () => {
  it('compares a commit with the files on disk, new files as added; refuses what is not a commit', async () => {
    const { execFileSync } = await import('node:child_process')
    const { writeFileSync } = await import('node:fs')
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', env.project, ...args], { stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
    writeFileSync(join(env.project, 'kept.txt'), 'one\n')
    git('init', '-q', '-b', 'main')
    git('add', 'kept.txt')
    git('commit', '-q', '-m', 'First')
    writeFileSync(join(env.project, 'kept.txt'), 'two\n')
    writeFileSync(join(env.project, 'new.txt'), 'new\n')
    const core = await open()
    const project = await core.addProject(env.project)
    const page = (await core.history(project, 0, 10, true))!
    expect(page.commits.map((commit) => commit.subject)).toEqual(['First'])
    expect(await core.commit(project, page.commits[0]!.hash)).toMatchObject({ subject: 'First', body: '', head: true })
    expect(await core.comparison(project, 'HEAD', WORKTREE)).toEqual([
      { path: 'kept.txt', status: 'M', added: 1, removed: 1 },
      { path: 'new.txt', status: 'A', added: 0, removed: 0, untracked: true },
    ])
    expect((await core.comparison(project, WORKTREE, 'HEAD'))!.find((file) => file.path === 'new.txt')?.status).toBe('D')
    expect(await core.compared(project, 'HEAD', WORKTREE, 'kept.txt')).toContain('+two')
    await expect(core.comparison(project, 'HEAD', '-p')).rejects.toThrow('not a commit')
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
