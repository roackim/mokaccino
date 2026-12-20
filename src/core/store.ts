/**
 * mokaccino's files, under `XDG_STATE_HOME/mokaccino/` (design_base.md):
 *
 *     projects.json              the projects in the sidebar
 *     last-settings.json         the settings last picked: a new session's
 *     sessions/<id>/
 *       session.json             project, settings, title, number, dates, last outcome
 *       conversation.json        moka's --save / --load file
 *
 * Every write goes to a temporary file first, then replaces the old one: a
 * crash never leaves half a file.
 */
import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import type { Project, Settings, SetupInfo, TurnOutcome } from '../shared'
import { checkHost, type RemoteMoka } from './remote'
import { writeAtomic } from './atomic'

/** A session's id: a folder name under `sessions/`, never a path. */
const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/

function checkSessionId(id: string): string {
  if (typeof id !== 'string' || !SESSION_ID.test(id)) throw new Error('bad session id')
  return id
}

export interface SessionMeta {
  project: Project
  settings: Settings
  /**
   * Given by the user. Else "Chat #`number`"; a session from before numbers
   * (or a sandbox setup) takes its first message.
   */
  title?: string
  /** Its number in its project, from 1 ("Chat #3"): one more than the highest there when it was made. */
  number?: number
  /** ISO dates. */
  created: string
  updated: string
  lastOutcome?: TurnOutcome
  /** ISO dates: when its last turn ended (done or failed), and when the user last had it on screen. Later `ended`: not seen. */
  ended?: string
  seen?: string
  /** A sandbox setup session. */
  setup?: SetupInfo
}

/** Where a host's sessions are kept: this machine's, or a remote host's (`HostStore`). */
export interface SessionStore {
  /** Every readable session, by id (a broken one is skipped). */
  sessions(): Promise<Map<string, SessionMeta>>
  saveSession(id: string, meta: SessionMeta): Promise<void>
  /** Deletes session `id`'s folder and what is left in it. */
  removeSession(id: string): Promise<void>
  /** The conversation file of session `id` (moka writes it), where moka runs. */
  conversation(id: string): string
}

export class Store implements SessionStore {
  constructor(readonly dir: string) {}

  async projects(): Promise<Project[]> {
    const data = await this.readJson(join(this.dir, 'projects.json'))
    const list = isObject(data) && Array.isArray(data['projects']) ? data['projects'] : []
    return list.filter(isProject)
  }

  async saveProjects(projects: Project[]): Promise<void> {
    await this.writeJson(join(this.dir, 'projects.json'), { projects })
  }

  /** The settings last picked for a session (what a new one starts with); none at first. */
  async lastSettings(): Promise<Settings> {
    const data = await this.readJson(join(this.dir, 'last-settings.json'))
    if (!isObject(data)) return {}
    const settings: Settings = {}
    for (const key of ['server', 'model', 'effort', 'role'] as const) {
      if (typeof data[key] === 'string') settings[key] = data[key]
    }
    if (typeof data['sandbox'] === 'string' || data['sandbox'] === null) settings.sandbox = data['sandbox']
    return settings
  }

  async saveLastSettings(settings: Settings): Promise<void> {
    await this.writeJson(join(this.dir, 'last-settings.json'), settings)
  }

  /** Every readable session, by id (a broken one is skipped). */
  async sessions(): Promise<Map<string, SessionMeta>> {
    const found = new Map<string, SessionMeta>()
    let ids: string[]
    try {
      ids = await readdir(join(this.dir, 'sessions'))
    } catch {
      return found
    }
    for (const id of ids) {
      if (!SESSION_ID.test(id)) continue
      const meta = await this.readJson(this.sessionFile(id))
      if (isMeta(meta)) found.set(id, meta)
    }
    return found
  }

  async saveSession(id: string, meta: SessionMeta): Promise<void> {
    checkSessionId(id)
    await this.writeJson(this.sessionFile(id), meta)
  }

  /** Deletes session `id`'s folder and what is left in it. */
  async removeSession(id: string): Promise<void> {
    checkSessionId(id)
    await rm(join(this.dir, 'sessions', id), { recursive: true, force: true })
  }

  /** The conversation file of session `id` (moka writes it). */
  conversation(id: string): string {
    checkSessionId(id)
    return join(this.dir, 'sessions', id, 'conversation.json')
  }

  private sessionFile(id: string): string {
    return join(this.dir, 'sessions', id, 'session.json')
  }

  private async readJson(path: string): Promise<unknown> {
    try {
      return JSON.parse(await readFile(path, 'utf8'))
    } catch {
      return undefined
    }
  }

  private async writeJson(path: string, value: unknown): Promise<void> {
    await writeAtomic(path, JSON.stringify(value, null, 2) + '\n')
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The sessions of a remote host, kept there as here (FOUNDATIONAL_DECISIONS.md):
 * `~/.mokaccino-server/sessions/<id>/`, `session.json` and `conversation.json`.
 */
export class HostStore implements SessionStore {
  constructor(private readonly moka: RemoteMoka) {}

  async sessions(): Promise<Map<string, SessionMeta>> {
    const found = new Map<string, SessionMeta>()
    for (const [id, text] of Object.entries(await this.moka.sessions())) {
      if (!SESSION_ID.test(id)) continue
      try {
        const meta: unknown = JSON.parse(text)
        if (isMeta(meta)) found.set(id, meta)
      } catch {
        // a broken one is skipped
      }
    }
    return found
  }

  async saveSession(id: string, meta: SessionMeta): Promise<void> {
    checkSessionId(id)
    await this.moka.writeFile(`sessions/${id}/session.json`, JSON.stringify(meta, null, 2) + '\n')
  }

  async removeSession(id: string): Promise<void> {
    checkSessionId(id)
    await this.moka.removeFile(`sessions/${id}`)
  }

  conversation(id: string): string {
    checkSessionId(id)
    return `~/.mokaccino-server/sessions/${id}/conversation.json`
  }
}

function isProject(value: unknown): value is Project {
  if (!isObject(value) || typeof value['path'] !== 'string') return false
  if (value['host'] === 'local') return true
  try {
    checkHost(value['host'])
    return true
  } catch {
    return false
  }
}

function isMeta(value: unknown): value is SessionMeta {
  return (
    isObject(value) &&
    isProject(value['project']) &&
    isObject(value['settings']) &&
    typeof value['created'] === 'string' &&
    typeof value['updated'] === 'string'
  )
}
