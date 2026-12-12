/**
 * What the core's tests share (core*.test.ts, split so they run in
 * parallel): a moka env and the cores opened, made and closed around each
 * test. `env` is a live binding: the test's own.
 */
import { join } from 'node:path'
import { afterEach, beforeEach } from 'vitest'
import { Core, type CoreOptions } from '../src/core/core'
import { MODEL } from './fake-model'
import { mokaEnv, type MokaEnv } from './moka-env'

export let env: MokaEnv
let cores: Core[]

/** Each test of the file calling it: a fresh env, its cores closed after. */
export function useCore(): void {
  beforeEach(async () => {
    env = await mokaEnv()
    cores = []
  })
  afterEach(async () => {
    await Promise.all(cores.map((core) => core.close()))
    await env.dispose()
  })
}

export const settings = { server: 'fake', model: MODEL, role: 'chat', sandbox: null }

/** A core on the test's state folder, loaded from disk (a new one = the app reopened); `options` over the defaults. */
export async function open(options: Partial<CoreOptions> = {}): Promise<Core> {
  const core = new Core({ moka: env.moka, stateDir: join(env.root, 'mokaccino'), ...options })
  cores.push(core)
  await core.load()
  return core
}

export function turnEnded(core: Core, id: string): Promise<void> {
  return new Promise((resolve) =>
    core.on('event', (from, { event }) => from === id && event.type === 'TurnEnded' && resolve()),
  )
}
