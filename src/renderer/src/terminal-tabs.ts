/**
 * The terminals' tabs: a terminal opens as a tab of its project; one whose
 * tab is gone (closed, its project hidden) ends; one whose shell exits
 * closes its tab, unless it could not start (then it stays, to show why).
 * Terminals end with the app: tabs kept from an earlier run go.
 */
import { createEffect } from 'solid-js'
import { createStore } from 'solid-js/store'
import { projectKey, type Project } from '../../shared'
import { api } from './api'
import { disposeTerminal } from './components/TerminalView'
import { closeWhere, emptyLayout, nextTerminal, openTab, tabKey, terminalIds, type Layout } from './layout'
import { failed } from './notices'

export function createTerminalTabs(app: {
  layouts: () => Record<string, Layout>
  setLayouts: (change: (all: Record<string, Layout>) => Record<string, Layout>) => void
  /** Tabs closed: the window settles (the chat in focus; home when none is left). */
  closed: () => void
}) {
  /** When each terminal of this window opened: one that ends right away stays, to show why. */
  const opened = new Map<string, number>()
  const reopening = new Set<string>()
  /** Terminals whose sandbox is stopping: they end, their tabs stay, saying so (true once ended). */
  const [stopped, setStopped] = createStore<Record<string, boolean>>({})
  const closeTabs = (gone: (id: string) => boolean) =>
    app.setLayouts((all) =>
      Object.fromEntries(Object.entries(all).map(([project, one]) => [project, closeWhere(one, (tab) => tab.kind === 'terminal' && gone(tab.id))])),
    )

  // A terminal whose tab is gone ends: its shell gets a hangup.
  let open = new Set<string>()
  createEffect(() => {
    const now = new Set(Object.values(app.layouts()).flatMap((one) => terminalIds(one)))
    for (const id of open) {
      if (now.has(id)) continue
      void api.closeTerminal(id).catch(() => {})
      disposeTerminal(id)
      opened.delete(id)
      setStopped(id, undefined!)
    }
    open = now
  })

  /**
   * A shell that exited: its tab closes, as VS Code's, whatever its code (bash's `exit` often
   * ends with the last command's). One that could not start (125 to 127, none, or ended within
   * 3 s: a sandbox not built…) stays to show why.
   */
  const ended = (id: string, code: number | null) => {
    const at = opened.get(id)
    opened.delete(id)
    if (id in stopped) return void setStopped(id, true)
    if (code === null || (code >= 125 && code <= 127) || (at !== undefined && Date.now() - at < 3000)) return
    if (!Object.values(app.layouts()).some((one) => terminalIds(one).includes(id))) return
    const key = `terminal:${id}`
    app.setLayouts((all) => Object.fromEntries(Object.entries(all).map(([project, one]) => [project, closeWhere(one, (tab) => tabKey(tab) === key)])))
    app.closed()
  }

  /** Where `tabId`'s tab is: its project's key and the tab. */
  const tabOf = (id: string) => {
    for (const [key, one] of Object.entries(app.layouts()))
      for (const group of one.groups) for (const tab of group.tabs) if (tab.kind === 'terminal' && tab.id === id) return { key, tab }
    return undefined
  }

  return {
    ended,
    /** These terminals end with their sandbox: their tabs stay, saying "sandbox stopped". */
    stopping(ids: string[]) {
      for (const id of ids) setStopped(id, false)
    },
    /** Ended with its sandbox (its tab offers to reopen it). */
    stoppedWithSandbox: (id: string): boolean => stopped[id] === true,
    /** A terminal that ended with its sandbox, opened again in it, in the same tab's place. */
    async reopen(project: Project, id: string) {
      if (reopening.has(id)) return
      const where = tabOf(id)
      if (!where || where.tab.kind !== 'terminal') return
      const { sandbox, n } = where.tab
      reopening.add(id)
      try {
        const next = await api.openTerminal(project, 80, 24, sandbox)
        const current = tabOf(id)
        if (!current || current.tab.kind !== 'terminal') {
          void api.closeTerminal(next).catch(() => undefined)
          return
        }
        opened.set(next, Date.now())
        setStopped(id, undefined!)
        app.setLayouts((all) => ({
          ...all,
          [current.key]: {
            ...all[current.key]!,
            groups: all[current.key]!.groups.map((group) => ({
              ...group,
              tabs: group.tabs.map((tab) => (tab.kind === 'terminal' && tab.id === id ? { ...tab, id: next, n } : tab)),
              ...(group.active === `terminal:${id}` && { active: `terminal:${next}` }),
              ...(group.preview === `terminal:${id}` && { preview: `terminal:${next}` }),
            })),
          },
        }))
      } catch (error) {
        failed('No terminal', error)
      } finally {
        reopening.delete(id)
      }
    },
    /** Opens a terminal in `project`, in its focused group; in `sandbox` when given. */
    async open(project: Project, sandbox?: string) {
      try {
        const id = await api.openTerminal(project, 80, 24, sandbox)
        opened.set(id, Date.now())
        const key = projectKey(project)
        app.setLayouts((all) => {
          const now = all[key] ?? emptyLayout()
          return { ...all, [key]: openTab(now, { kind: 'terminal', id, n: nextTerminal(now), ...(sandbox && { sandbox }) }) }
        })
      } catch (error) {
        failed('No terminal', error)
      }
    },
    /** Opens a terminal in `project` with no tab (a build kept out of sight): its id, or why not. */
    async start(project: Project): Promise<string> {
      const id = await api.openTerminal(project, 120, 30)
      opened.set(id, Date.now())
      return id
    },
    /** Shows a terminal opened with `start` as a tab of `project`, named for what it does (`title`). */
    reveal(project: Project, id: string, title?: string) {
      const key = projectKey(project)
      app.setLayouts((all) => {
        const now = all[key] ?? emptyLayout()
        return { ...all, [key]: openTab(now, { kind: 'terminal', id, n: nextTerminal(now), ...(title && { title }) }) }
      })
    },
    /** At start: the tabs of terminals no longer running go; those that ended meanwhile, as they ended. */
    async adopt() {
      const running = await api.terminals()
      const known = new Set(running.map((one) => one.id))
      closeTabs((id) => !known.has(id))
      for (const one of running) if (one.exit !== undefined) ended(one.id, one.exit)
    },
  }
}
