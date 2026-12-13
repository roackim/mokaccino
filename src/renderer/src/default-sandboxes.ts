import { createStore } from 'solid-js/store'
import { projectKey, type Project } from '../../shared'
import { api } from './api'
import { persisted } from './persisted'

/**
 * Each project's default sandbox, as read (null: none; missing: not read
 * yet): the Sandboxes panel's picker, its icon in the strip, the shield
 * after the project's name in the sidebar.
 */
const [defaults, setDefaults] = createStore<Record<string, string | null>>({})
/** The projects whose default sandbox is read, or being read. */
const asked = new Set<string>()

/** `project`'s default sandbox; read once, when first asked. */
export function defaultSandbox(project: Project): string | null | undefined {
  const key = projectKey(project)
  if (!asked.has(key)) {
    asked.add(key)
    void readDefaultSandbox(project)
  }
  return defaults[key]
}

/** The projects whose new terminals start in their default sandbox (the Sandboxes panel's checkbox). */
const sandboxTerminals = persisted<Record<string, boolean>>('sandbox-terminals', {})

/** Whether `project`'s new terminals start in its default sandbox (off unless asked). */
export const terminalsInSandbox = (project: Project): boolean => !!sandboxTerminals()[projectKey(project)]

export function setTerminalsInSandbox(project: Project, on: boolean): void {
  const all = { ...sandboxTerminals() }
  if (on) all[projectKey(project)] = true
  else delete all[projectKey(project)]
  sandboxTerminals.set(all)
}

/** Where `project`'s new terminal starts: its default sandbox when asked and it has one; else this machine (undefined). */
export const terminalSandbox = (project: Project): string | undefined =>
  (terminalsInSandbox(project) && defaultSandbox(project)) || undefined

/** Reads `project`'s default sandbox again (after it changed). */
export async function readDefaultSandbox(project: Project): Promise<string | null> {
  const name = await api.projectSandbox(project).catch(() => null)
  setDefaults(projectKey(project), name)
  return name
}
