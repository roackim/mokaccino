/**
 * A real moka against the fake model, in temporary folders: its config
 * (`MOKA_CONFIG_DIR`), state and cache, and a project folder to work in.
 *
 * Which moka: `$MOKA` (a path), else mokaccino's own bundle (`npm run
 * moka`); never the PATH's, which may not match this build (lockstep).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Moka, mokaCommand } from '../src/core/moka'
import { Session, type Numbered, type SessionOptions } from '../src/core/session'
import type { EventOf, EventType } from '../src/core/events'
import { FakeModel, MODEL } from './fake-model'

/** The moka the tests run: `MOKA`, else mokaccino's own (`npm run moka`); undefined: none. */
export const MOKA_COMMAND = mokaCommand(join(process.cwd(), 'build', 'moka', 'moka'))

export interface MokaEnv {
  model: FakeModel
  moka: Moka
  /** The project folder. */
  project: string
  root: string
  /** A session on the fake model, tools on the host. */
  session(options?: Partial<SessionOptions>): Session
  dispose(): Promise<void>
}

export async function mokaEnv(): Promise<MokaEnv> {
  // Never the PATH's moka: it may not be this build's (lockstep).
  if (!MOKA_COMMAND) throw new Error('no moka to test: npm run moka (or MOKA=<path to moka>)')
  const model = new FakeModel()
  const url = await model.start()
  const root = mkdtempSync(join(tmpdir(), 'mokaccino-test-'))
  const config = join(root, 'config')
  const project = join(root, 'project')
  mkdirSync(config)
  mkdirSync(project)
  // One attempt: moka reads retry_attempts as the number of attempts.
  writeFileSync(
    join(config, 'servers.toml'),
    `[servers.fake]\ntype = "openai-compatible"\nbase_url = "${url}"\nretry_attempts = 1\nretry_delay = 0.1\n`,
  )
  // The test roles, written here: moka seeds its own only into an empty folder.
  // chat: no tools. asker: tools ask first (approvals), and the agent may ask questions.
  mkdirSync(join(config, 'roles'))
  writeFileSync(
    join(config, 'roles', 'chat.toml'),
    'description = "test"\nprompt = "test"\n\n[tools]\nread = "no"\nwrite = "no"\nedit = "no"\nbash = "no"\nask = "no"\n',
  )
  writeFileSync(
    join(config, 'roles', 'asker.toml'),
    'description = "test"\nprompt = "test"\n\n[tools]\nread = "yes"\nwrite = "ask"\nedit = "ask"\nbash = "ask"\nask = "yes"\n',
  )
  const moka = new Moka({
    command: MOKA_COMMAND,
    env: {
      ...process.env,
      MOKA_CONFIG_DIR: config,
      XDG_STATE_HOME: join(root, 'state'),
      XDG_CACHE_HOME: join(root, 'cache'),
    },
  })
  const sessions: Session[] = []
  return {
    model,
    moka,
    project,
    root,
    session(options = {}) {
      const session = new Session({
        moka,
        cwd: project,
        ...options,
        settings: { server: 'fake', model: MODEL, role: 'chat', sandbox: null, ...options.settings },
      })
      sessions.push(session)
      return session
    },
    async dispose() {
      await Promise.all(sessions.map((session) => session.close()))
      await model.close()
      rmSync(root, { recursive: true, force: true })
    },
  }
}

/** Resolves with the first event of `type` numbered above `after`, kept or to come. */
export function next<T extends EventType>(
  session: Session,
  type: T,
  after = 0,
  timeoutMs = 15_000,
): Promise<EventOf<T> & { seq: number }> {
  const match = ({ seq, event }: Numbered) =>
    seq > after && event.type === type ? { ...(event as EventOf<T>), seq } : undefined
  for (const numbered of session.since(after)) {
    const found = match(numbered)
    if (found) return Promise.resolve(found)
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      session.off('event', listener)
      reject(new Error(`no ${type} after event ${after} within ${timeoutMs} ms`))
    }, timeoutMs)
    const listener = (numbered: Numbered) => {
      const found = match(numbered)
      if (!found) return
      clearTimeout(timer)
      session.off('event', listener)
      resolve(found)
    }
    session.on('event', listener)
  })
}

/** The text of the `Token` events numbered above `after`. */
export function tokens(session: Session, after = 0): string {
  return session
    .since(after)
    .flatMap(({ event }) => (event.type === 'Token' ? [event.text] : []))
    .join('')
}
