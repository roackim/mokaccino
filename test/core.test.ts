/** The core: sessions created idle, moka started on the first message. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Core } from '../src/core/core'
import type { Numbered, SessionInfo } from '../src/core/events'
import { MODEL } from './fake-model'
import { mokaEnv, type MokaEnv } from './moka-env'

let env: MokaEnv
let core: Core

beforeEach(async () => {
  env = await mokaEnv()
  core = new Core(env.moka)
})

afterEach(async () => {
  await core.close()
  await env.dispose()
})

const settings = { server: 'fake', model: MODEL, role: 'chat', sandbox: null }

function turnEnded(id: string): Promise<void> {
  return new Promise((resolve) =>
    core.on('event', (from, { event }) => from === id && event.type === 'TurnEnded' && resolve()),
  )
}

describe('the core', () => {
  it('starts moka on the first message and numbers the message first', async () => {
    env.model.script([{ text: 'hello' }])
    const { id, status } = core.create(env.project, settings)
    expect(status).toBe('stopped')
    const statuses: SessionInfo['status'][] = []
    core.on('status', (info) => statuses.push(info.status))

    const ended = turnEnded(id)
    await core.prompt(id, 'hi')
    await ended
    const types = core.since(id, 0).map(({ event }) => event.type)
    expect(types.slice(0, 2)).toEqual(['Ready', 'User'])
    expect(types.indexOf('User')).toBeLessThan(types.indexOf('Start'))
    expect(statuses).toEqual(['starting', 'idle', 'running', 'idle'])
    expect(core.list()).toEqual([{ id, project: env.project, status: 'idle', lastOutcome: 'done' }])
  })

  it('puts a failed start in the session events', async () => {
    const { id } = core.create(env.project, { ...settings, model: 'missing' })
    const events: Numbered[] = []
    core.on('event', (_id, numbered) => events.push(numbered))
    await core.prompt(id, 'hi')
    expect(events.map(({ event }) => event.type)).toEqual(['Failure'])
    expect(core.list()[0]?.status).toBe('crashed')
  })

  it('refuses what it cannot check', async () => {
    const { id } = core.create(env.project, settings)
    await expect(core.prompt('nope', 'hi')).rejects.toThrow('no such session')
    await expect(core.prompt(id, '  ')).rejects.toThrow('empty message')
    expect(() => core.since('nope', 0)).toThrow('no such session')
    await expect(core.approve(id, 'c1')).rejects.toThrow('no such tool call')
    await expect(core.answer(id, { q1: { choices: 'b' } })).rejects.toThrow('bad answers')
    await expect(core.answer(id, ['b'])).rejects.toThrow('bad answers')
    await expect(core.answer(id, null)).rejects.toThrow('no question waits')
  })
})
