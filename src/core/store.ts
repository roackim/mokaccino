/**
 * mokaccino's files, under `XDG_STATE_HOME/mokaccino/` (design_base.md):
 *
 *     projects.json              the projects in the sidebar
 *     last-settings.json         the settings last picked: a new session's
 *     sessions/<id>/
 *       session.json             project, settings, title, dates, last outcome
 *       conversation.json        moka's --save / --load file
 *
 * Every write goes to a temporary file first, then replaces the old one: a
 * crash never leaves half a file.
 */
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Project, Settings, SetupInfo, TurnOutcome } from './events'

export interface SessionMeta {
  project: Project
  settings: Settings
  /** Given by the user, else the first message; absent before any. */
  title?: string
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

export class Store {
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
      const meta = await this.readJson(this.sessionFile(id))
      if (isMeta(meta)) found.set(id, meta)
    }
    return found
  }

  async saveSession(id: string, meta: SessionMeta): Promise<void> {
    await this.writeJson(this.sessionFile(id), meta)
  }

  /** Deletes session `id`'s folder and what is left in it. */
  async removeSession(id: string): Promise<void> {
    await rm(join(this.dir, 'sessions', id), { recursive: true, force: true })
  }

  /** The conversation file of session `id` (moka writes it). */
  conversation(id: string): string {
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
    await mkdir(join(path, '..'), { recursive: true })
    const temporary = `${path}.${randomUUID()}.tmp`
    await writeFile(temporary, JSON.stringify(value, null, 2) + '\n', 'utf8')
    await rename(temporary, path)
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isProject(value: unknown): value is Project {
  return isObject(value) && value['host'] === 'local' && typeof value['path'] === 'string'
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
