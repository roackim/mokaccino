/**
 * Each project's sandboxes as they run (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-14, "A project runs in a sandbox"): with podman and docker, a
 * container per sandbox that its chats, terminals and git share
 * (`moka sandbox status`); bubblewrap has none, so it is active while
 * something uses it, or once started by hand (the same look for every
 * type). Read when first asked, then again when something may have
 * changed it (`readSandboxRuns`).
 */
import { createStore } from 'solid-js/store'
import { projectKey, type Project, type SandboxRun } from '../../shared'
import { api } from './api'

const [runs, setRuns] = createStore<Record<string, SandboxRun[]>>({})
/** The projects read, or being read. */
const asked = new Set<string>()
const reading = new Map<string, { project: Project; dirty: boolean; promise: Promise<void> }>()

/** `project`'s sandboxes as they run; read once, when first asked (undefined until then). */
function sandboxRuns(project: Project): SandboxRun[] | undefined {
  const key = projectKey(project)
  if (!asked.has(key)) {
    asked.add(key)
    void readSandboxRuns(project)
  }
  return runs[key]
}

/** Reads `project`'s sandboxes again (one read at a time; another asked meanwhile follows it). */
export function readSandboxRuns(project: Project): Promise<void> {
  const key = projectKey(project)
  asked.add(key)
  const now = reading.get(key)
  if (now) {
    now.project = project
    now.dirty = true
    return now.promise
  }
  const state = { project, dirty: false, promise: Promise.resolve() }
  const next = (async () => {
    try {
      do {
        state.dirty = false
        asked.add(key)
        try {
          const list = await api.sandboxStatus(state.project)
          setRuns(key, list)
        } catch {
          asked.delete(key)
        }
      } while (state.dirty)
    } finally {
      if (reading.get(key) === state) reading.delete(key)
    }
  })()
  state.promise = next
  reading.set(key, state)
  return next
}

/** One of `project`'s sandboxes, as it runs. */
export const sandboxRun = (project: Project, name: string): SandboxRun | undefined => sandboxRuns(project)?.find((run) => run.name === name)

/** Has containers (podman, docker); else a process each (bubblewrap). */
export const hasContainers = (type: string | undefined): boolean => type === 'podman' || type === 'docker'

/** Its container runs. */
export const containerRunning = (run: SandboxRun | undefined): boolean => !!run?.containers.some((one) => one.running)

/** A container runs from it as it was (its file changed, its image rebuilt): a restart applies it. */
export const outdated = (run: SandboxRun | undefined): boolean => !!run?.containers.some((one) => one.running && !one.current)

/** The ports its running containers publish, as `127.0.0.1:8100` (each once). */
export const ports = (run: SandboxRun | undefined): string[] => [
  ...new Set(run?.containers.filter((one) => one.running).flatMap((one) => one.ports.map((port) => port.split('->')[0]!)) ?? []),
]

// bubblewrap, started by hand: active until stopped (nothing runs for it).
const [started, setStarted] = createStore<Record<string, true>>({})
const startedKey = (project: Project, name: string) => `${projectKey(project)}\0${name}`

export const startedByHand = (project: Project, name: string): boolean => !!started[startedKey(project, name)]

export function setStartedByHand(project: Project, name: string, on: boolean): void {
  setStarted(startedKey(project, name), on ? true : undefined!)
}
