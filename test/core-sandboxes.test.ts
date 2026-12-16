/** The core and sandboxes: a project's own, and the setup that makes one. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { Core } from '../src/core/core'
import { SETUP_ROLE, writeSetupRole } from '../src/core/setup-role'
import { MODEL } from './fake-model'
import { env, open, settings, turnEnded, useCore } from './core-env'

useCore()

describe("a project's sandbox", () => {
  it('is set in the window only, and new chats start in it', async () => {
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
    // A chat run in a sandbox leaves the project's default alone: only the window sets it.
    await run(null)
    expect(await env.moka.projectSandbox(env.project)).toBeNull()
    await run('wrap')
    expect(await env.moka.projectSandbox(env.project)).toBeNull()
    const project = { host: 'local', path: env.project }
    const { server, model, role } = settings
    // Chosen in the window: a new chat starts in it, unless told otherwise.
    await core.setProjectSandbox(project, 'other')
    expect(await core.projectSandbox(project)).toBe('other')
    expect((await core.create(env.project, { server, model, role })).settings.sandbox).toBe('other')
    expect((await core.create(env.project, settings)).settings.sandbox).toBeNull()
    await core.setProjectSandbox(project, null)
    expect(await core.projectSandbox(project)).toBeNull()
    // None for the project: a new chat runs in none, not in the one picked last (wrap, other).
    expect((await core.create(env.project, { server, model, role })).settings.sandbox).toBeNull()
    await expect(core.setProjectSandbox(project, 'nope')).rejects.toThrow('unknown sandbox "nope"')
  })
})

describe("a project's sandboxes, running", () => {
  it('are listed with their containers; bubblewrap has none, and starting it does nothing', async () => {
    const sandboxes = join(env.moka.env['MOKA_CONFIG_DIR']!, 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    writeFileSync(join(sandboxes, 'wrap.toml'), 'type = "bubblewrap"\n')
    const core = await open()
    await core.addProject(env.project)
    const project = { host: 'local', path: env.project }
    expect(await core.sandboxStatus(project)).toContainEqual({ name: 'wrap', type: 'bubblewrap', containers: [] })
    await core.sandboxAct(project, 'wrap', 'start')
    await expect(core.sandboxAct(project, 'nope', 'stop')).rejects.toThrow('unknown sandbox "nope"')
    await expect(core.sandboxAct(project, 'wrap', 'explode')).rejects.toThrow('bad action')
  })
})

describe('sandbox setup', () => {
  /** A core whose setup role goes in the test's moka config, as main writes it. */
  async function setupCore(): Promise<Core> {
    const folder = env.moka.env['MOKA_CONFIG_DIR']!
    const core = await open({ prepareSetup: () => writeSetupRole(folder) })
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

  it('shows what a turn made, and stays about it once reset', async () => {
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

    // A turn that changes nothing keeps what it changed before.
    env.model.script([{ text: 'Nothing to do.' }])
    const quiet = turnEnded(core, setup.id)
    await core.prompt(setup.id, 'thanks')
    await quiet
    // The turn's end is read after it (sandboxes compared): a bounded wait, as nothing says it found none.
    await new Promise((resolve) => setTimeout(resolve, 500))
    expect(core.list().find((one) => one.id === setup.id)?.setup?.changes).toHaveLength(1)

    // Kept across a restart of the app.
    const again = await open()
    expect(again.list().find((one) => one.id === setup.id)?.setup?.changes[0]?.name).toBe('box')
    // Started over: what it changed forgotten, what it is about kept (its sandbox's tab finds it).
    await again.reset(setup.id)
    expect(again.list().find((one) => one.id === setup.id)?.setup).toMatchObject({ sandbox: 'box', changes: [] })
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

    // Restarted: the same sandbox, a new moka.
    await core.restart(from.id)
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
