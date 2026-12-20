/**
 * Starting, stopping and restarting a project's sandbox (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-14, "A project runs in a sandbox"): who uses it (its chats, those
 * working, their background shells, its terminals), and the actions, the
 * same for every type. Stopping ends what runs in it: the chats working are
 * stopped first, its terminals stay as tabs that say so. Restarting applies
 * a changed sandbox: its container anew, its chats' moka restarted; now
 * (interrupting the chats working) or once they are done.
 */
import { createEffect } from 'solid-js'
import { createStore } from 'solid-js/store'
import { betweenTurns, inTurn, projectKey, type Project, type SessionInfo } from '../../shared'
import { api } from './api'
import { ask } from './notices'
import { containerRunning, hasContainers, outdated, readSandboxRuns, sandboxRun, setStartedByHand, startedByHand } from './sandbox-runs'

/** Who uses a sandbox in a project. */
export interface SandboxUse {
  chats: SessionInfo[]
  /** Those in a turn. */
  working: SessionInfo[]
  /** Their background commands still running. */
  shells: number
  /** Its terminals' ids. */
  terminals: string[]
}

export type SandboxDo = 'start' | 'stop' | 'restart'

/** What stopping (or restarting) interrupts, named: the chats working; stopping also ends background shells and terminals. */
export function interrupts(use: SandboxUse, action: 'stop' | 'restart'): string[] {
  const parts = use.working.map((one) => one.title || 'New session')
  if (action === 'stop' && use.shells) parts.push(`${use.shells} background ${use.shells === 1 ? 'shell' : 'shells'}`)
  if (action === 'stop' && use.terminals.length) parts.push(`${use.terminals.length} ${use.terminals.length === 1 ? 'terminal' : 'terminals'}`)
  return parts
}

export function createSandboxControl(app: {
  sessions: () => SessionInfo[]
  /** The project's default sandbox (where a chat that names none runs). */
  defaultOf: (project: Project) => string | null | undefined
  /** The ids of the project's terminals open in `name`. */
  terminalsIn: (project: Project, name: string) => string[]
  /** Stage or roll back terminals ending because their sandbox stops: their tabs stay, saying so. */
  stopping: (ids: string[], on: boolean) => void
  failed: (what: string, error: unknown) => void
}) {
  const sameProject = (a: Project, b: Project) => projectKey(a) === projectKey(b)
  /** The sandbox a chat runs in: its own, else its project's. */
  const chatSandbox = (session: SessionInfo) =>
    session.settings.sandbox === undefined ? app.defaultOf(session.project) : session.settings.sandbox

  const use = (project: Project, name: string): SandboxUse => {
    const chats = app.sessions().filter((one) => !one.setup && sameProject(one.project, project) && chatSandbox(one) === name)
    return {
      chats,
      working: chats.filter((one) => inTurn(one.status)),
      shells: chats.reduce((sum, one) => sum + (one.background ?? 0), 0),
      terminals: app.terminalsIn(project, name),
    }
  }

  /** Active: its container runs; bubblewrap, something uses it or it was started by hand. */
  const active = (project: Project, name: string, type: string | undefined): boolean => {
    if (hasContainers(type)) return containerRunning(sandboxRun(project, name))
    const now = use(project, name)
    return startedByHand(project, name) || now.chats.some((one) => !betweenTurns(one.status)) || now.terminals.length > 0
  }

  /** Changed since it started: its container outdated, or chats on it running an older config. */
  const changed = (project: Project, name: string): boolean =>
    outdated(sandboxRun(project, name)) || use(project, name).chats.some((one) => one.stale)

  // The restarts waiting for the chats working to be done.
  const [pending, setPending] = createStore<Record<string, { project: Project; name: string; type?: string }>>({})
  const pendingKey = (project: Project, name: string) => `${projectKey(project)}\0${name}`

  /** Stops the chats working on it, and waits for them to be between turns. */
  const interrupt = async (project: Project, name: string) => {
    const working = use(project, name).working
    await Promise.all(working.map((one) => api.stop(one.id).catch(() => undefined)))
    for (let wait = 0; wait < 100 && use(project, name).working.length; wait++) await new Promise((done) => setTimeout(done, 100))
  }

  const act = async (project: Project, name: string, type: string | undefined, action: SandboxDo): Promise<void> => {
    setPending(pendingKey(project, name), undefined!)
    let marked: string[] = []
    try {
      if (action === 'start') {
        if (hasContainers(type)) await api.sandboxAct(project, name, 'start')
        else setStartedByHand(project, name, true)
        return
      }
      await interrupt(project, name)
      const now = use(project, name)
      marked = now.terminals
      app.stopping(marked, true)
      if (hasContainers(type)) await api.sandboxAct(project, name, action)
      else {
        // No container: what runs is each terminal's shell and each chat's moka (its background shells).
        await Promise.all(now.terminals.map((id) => api.closeTerminal(id).catch(() => undefined)))
        if (action === 'stop') {
          setStartedByHand(project, name, false)
          await Promise.all(now.chats.filter((one) => one.background > 0).map((one) => api.restart(one.id).catch(() => undefined)))
        }
      }
      // A changed sandbox: its chats' moka restarted, to run it as it is now.
      if (action === 'restart') await Promise.all(use(project, name).chats.filter((one) => one.stale).map((one) => api.restart(one.id)))
    } catch (error) {
      const alive = new Set(use(project, name).terminals)
      app.stopping(marked.filter((id) => alive.has(id)), false)
      app.failed(action === 'start' ? 'Not started' : action === 'stop' ? 'Not stopped' : 'Not restarted', error)
    } finally {
      void readSandboxRuns(project)
    }
  }

  /** Restarts it once no chat on it is working. */
  const restartWhenIdle = (project: Project, name: string, type: string | undefined) => {
    if (!use(project, name).working.length) return void act(project, name, type, 'restart')
    setPending(pendingKey(project, name), { project, name, ...(type && { type }) })
  }

  createEffect(() => {
    for (const [key, wait] of Object.entries(pending)) {
      if (!wait || use(wait.project, wait.name).working.length) continue
      setPending(key, undefined!)
      void act(wait.project, wait.name, wait.type, 'restart')
    }
  })

  return {
    use,
    active,
    changed,
    act,
    restartWhenIdle,
    waiting: (project: Project, name: string): boolean => !!pending[pendingKey(project, name)],
    cancelWaiting: (project: Project, name: string) => setPending(pendingKey(project, name), undefined!),
  }
}

export type SandboxControl = ReturnType<typeof createSandboxControl>

/** Whether to go on: what stopping or restarting would interrupt is asked first. */
export async function confirmed(control: SandboxControl, project: Project, name: string, action: SandboxDo): Promise<boolean> {
  if (action === 'start') return true
  const parts = interrupts(control.use(project, name), action)
  const verb = action === 'stop' ? 'Stop' : 'Restart'
  return !parts.length || ask(`${verb} ${name}? Interrupts ${parts.join(', ')}.`, `${verb} anyway`)
}

/** Starts, stops or restarts it, asked first when it interrupts something. */
export async function actAsked(control: SandboxControl, project: Project, name: string, type: string | undefined, action: SandboxDo): Promise<void> {
  if (await confirmed(control, project, name, action)) await control.act(project, name, type, action)
}
