import { createStore } from 'solid-js/store'
import { projectKey, type Project } from '../../shared'
import { api } from './api'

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

/**
 * Where `project`'s new terminal starts: the sandbox it runs in, as its chats
 * and git (FOUNDATIONAL_DECISIONS.md, 2026-12-14); none: this machine (undefined).
 */
export const terminalSandbox = (project: Project): string | undefined => defaultSandbox(project) || undefined

/** Reads `project`'s default sandbox again (after it changed). */
export async function readDefaultSandbox(project: Project): Promise<string | null> {
  const key = projectKey(project)
  try {
    const name = await api.projectSandbox(project)
    setDefaults(key, name)
    return name
  } catch {
    asked.delete(key)
    return defaults[key] ?? null
  }
}
