/** Per-session settings: choices from `moka list`, changes between turns with a restart. */
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Core } from '../src/core/core'
import type { ModelChoice, NamedChoice } from '../src/core/events'
import { CONTEXT_WINDOW, MODEL } from './fake-model'
import { mokaEnv, type MokaEnv } from './moka-env'

let env: MokaEnv
let core: Core

beforeEach(async () => {
  env = await mokaEnv()
  core = new Core({ moka: env.moka, stateDir: join(env.root, 'mokaccino') })
  await core.load()
  await core.addProject(env.project)
})

afterEach(async () => {
  await core.close()
  await env.dispose()
})

const settings = { server: 'fake', model: MODEL, role: 'chat', sandbox: null }

function nextEvent(id: string, type: string): Promise<Record<string, unknown>> {
  return new Promise((resolve) =>
    core.on('event', (from, { event }) => from === id && event.type === type && resolve(event as never)),
  )
}

async function turn(id: string, text: string): Promise<void> {
  const ended = nextEvent(id, 'TurnEnded')
  await core.prompt(id, text)
  await ended
}

describe('choices', () => {
  it('come from moka list, in the session project', async () => {
    const { id } = await core.create(env.project, settings)
    const models = await core.choices(id, 'models')
    expect(models.error).toBeUndefined()
    expect(models.items as ModelChoice[]).toEqual([
      expect.objectContaining({ name: MODEL, server: 'fake', context_window: CONTEXT_WINDOW, efforts: ['low', 'medium', 'high'] }),
    ])
    const roles = (await core.choices(id, 'roles')).items as NamedChoice[]
    expect(roles.map((role) => role.name).sort()).toEqual(['asker', 'chat'])
    expect(((await core.choices(id, 'servers')).items as NamedChoice[]).map((server) => server.name)).toEqual(['fake'])
    await expect(core.choices(id, 'everything' as never)).rejects.toThrow('bad choice')
  })
})

describe('a settings change', () => {
  it('restarts an idle moka with --load: same conversation, new flags', async () => {
    env.model.script([{ text: 'first' }], [{ text: 'second' }])
    const { id } = await core.create(env.project, settings)
    await turn(id, 'remember me')

    const ready = nextEvent(id, 'Ready')
    await core.configure(id, { effort: 'high', role: 'asker' })
    expect(await ready).toMatchObject({ effort: 'high', role: 'asker' })
    expect(core.list()[0]).toMatchObject({ status: 'idle', settings: { effort: 'high', role: 'asker' } })

    await turn(id, 'still there?')
    const request = env.model.requests.at(-1)!
    expect(request['reasoning_effort']).toBe('high')
    expect(request.messages.map((message) => message.content)).toEqual(
      expect.arrayContaining(['remember me', 'first', 'still there?']),
    )
  })

  it('of a session not started yet is kept for its first start', async () => {
    env.model.script([{ text: 'ok' }])
    const { id } = await core.create(env.project, settings)
    await core.configure(id, { effort: 'low' })
    expect(core.list()[0]?.status).toBe('stopped')
    const ready = nextEvent(id, 'Ready')
    await turn(id, 'go')
    expect(await ready).toMatchObject({ effort: 'low' })
  })

  it('is refused while a turn runs', async () => {
    env.model.script([{ text: 'slow' }, { wait: 2000 }])
    const { id } = await core.create(env.project, settings)
    const started = nextEvent(id, 'Token')
    await core.prompt(id, 'go')
    await started
    await expect(core.configure(id, { effort: 'high' })).rejects.toThrow('between turns')
  })

  it('to a model moka does not have fails at once, and can be fixed', async () => {
    env.model.script([{ text: 'ok' }], [{ text: 'fixed' }])
    const { id } = await core.create(env.project, settings)
    await turn(id, 'go')
    const failure = nextEvent(id, 'Failure')
    await core.configure(id, { server: 'fake', model: 'missing-model' })
    expect(String((await failure)['message'])).toContain('missing-model')
    expect(core.list()[0]?.status).toBe('crashed')

    await core.configure(id, { server: 'fake', model: MODEL })
    await turn(id, 'again')
    expect(core.list()[0]).toMatchObject({ status: 'idle', lastOutcome: 'done' })
  })

  it('is checked', async () => {
    const { id } = await core.create(env.project, settings)
    await expect(core.configure(id, { color: 'red' })).rejects.toThrow('unknown setting')
    await expect(core.configure(id, { effort: 3 })).rejects.toThrow('bad effort')
    await expect(core.configure(id, { model: MODEL })).rejects.toThrow('belongs to a server')
    await expect(core.configure(id, 'high')).rejects.toThrow('bad settings')
  })
})
