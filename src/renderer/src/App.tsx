import { ArrowDown, BookOpen, Code, FileImage, FileText, GitCompareArrows, MessageSquare, Pencil, Plus, RefreshCw, Shield, SquareTerminal, UserCog } from 'lucide-solid'
import { createEffect, createMemo, createSignal, Index, on, onCleanup, onMount, Show, untrack, type JSX } from 'solid-js'
import { createStore, produce, reconcile } from 'solid-js/store'
import { accentColor, ACCENTS, DEFAULT_PREFS, hostOfKey, projectKey, terminalColors, type HostState, type Answers, type ModelChoice, type NamedChoice, type Numbered, type PastedImage, type Prefs, type Project, type SessionInfo } from '../../core/events'
import { AskSave, type SaveAnswer } from './components/AskSave'
import { ContextMenu } from './components/ContextMenu'
import { dirtyKeys, disposeEditor, editorKey, isDirty, moveEditor, saveEditor } from './components/Editor'
import { Lightbox } from './components/Lightbox'
import { MokaSetup } from './components/MokaSetup'
import { RemoteProject } from './components/RemoteProject'
import { modelOf, SettingsRow, type Change } from './components/SettingsRow'
import { fromShown, refusal, toDraft } from './images'
import { unmention } from './mentions'
import { Home } from './components/Home'
import { SettingsPage, setSettingsPage } from './components/SettingsPage'
import { SetupCard } from './components/SetupCard'
import { ActionsProvider } from './components/Actions'
import { Input } from './components/Input'
import { Pending, type AnswerBinding } from './components/Pending'
import { QueuedMessages } from './components/QueuedMessages'
import { RightBar, type PanelKind } from './components/RightBar'
import { SessionsPanel } from './components/SessionsPanel'
import { FilesPanel } from './components/FilesPanel'
import { Guarded, Notices } from './components/Notices'
import { ask, call, errorText, failed } from './notices'
import { ChangesPanel } from './components/ChangesPanel'
import { RolePanel } from './components/RolePanel'
import { copyToProject, MokaRolesPage, type ConfigFocus } from './components/MokaSettings'
import { MokaSandboxesPage } from './components/SandboxesPage'
import { Group, type TabLook } from './components/Group'
import { FileView } from './components/FileView'
import { GitDiffView } from './components/DiffViews'
import { FolderPicker } from './components/FolderPicker'
import { MessageMap } from './components/MessageMap'
import { QuickOpen } from './components/QuickOpen'
import { ServerBanner } from './components/ServerBanner'
import type { MokaStatus } from '../../preload'
import { baseName, fileShape, projectRelative } from './views'
import { closeWhere, emptyLayout, focusGroup, MAX_GROUPS, movePaths, moveTab, nextTerminal, openChats, openTab, readLayout, resizeGroups, showTab, shownTab, tabKey, terminalIds, within, type Layout, type Tab } from './layout'
import { disposeTerminal, terminalHasFocus, TerminalView } from './components/TerminalView'
import { Sidebar, sessionState } from './components/Sidebar'
import { Transcript } from './components/Transcript'
import { emptyTranscript, fold, waiting, type Transcript as Model } from './transcript'
import { chime } from './chime'
import { setCodeTheme } from './highlight'

const api = window.mokaccino

/** What moka offers in a project (`moka list`), for the bottom bar. */
interface Lists {
  models?: ModelChoice[]
  roles?: NamedChoice[]
  sandboxes?: NamedChoice[]
  error?: string
}

/** A session's transcript, built from its events once it is first opened, then kept live. */
interface View {
  transcript: Model
  apply: (numbered: Numbered) => void
  /** Live events held while the past ones load (fold skips what it has). */
  held: Numbered[] | undefined
}

export function App() {
  const [projects, setProjects] = createSignal<Project[]>([])
  /** Each remote host of a project, as the core reaches it. */
  const [hosts, setHosts] = createSignal<Record<string, HostState>>({})
  /** The remote project dialog is open. */
  const [remoteOpen, setRemoteOpen] = createSignal(false)
  const [sessions, setSessions] = createStore<Record<string, SessionInfo>>({})
  /** The sessions out of the list because their host is out of reach: their tabs' label, and where. */
  const [outOfReach, setOutOfReach] = createStore<Record<string, { title: string; host: string }>>({})
  const [active, setActive] = createSignal<string>()
  /** The settings page is open (in place of home or a session). */
  const [settingsOpen, setSettingsOpen] = createSignal(false)
  /** Per chat: the agent's questions are open, the input is its own answer (the draft is set aside). */
  const [answerings, setAnswerings] = createSignal<Record<string, AnswerBinding | null>>({})
  const answering = () => (active() ? (answerings()[active()!] ?? null) : null)
  // The questions are done: the input is the message again, and has the focus (its box may be new).
  createEffect(on(answering, (now, before) => before && !now && queueMicrotask(() => inputOf()?.focus()), { defer: true }))
  const [prefs, setPrefs] = createSignal<Prefs>(DEFAULT_PREFS)
  /**
   * Whether moka reaches a model (ServerBanner, the home page's first
   * step): read at start, when the window comes back, when the settings
   * close or moka's config is saved, and on "Check again" (`fresh`).
   */
  const [modelStatus, setModelStatus] = createSignal<MokaStatus>()
  const [checking, setChecking] = createSignal(false)
  const checkModels = (fresh = false) => {
    setChecking(true)
    void api
      .mokaStatus(fresh)
      .then(setModelStatus, () => {})
      .finally(() => setChecking(false))
  }
  checkModels()
  const onWindowFocus = () => checkModels()
  window.addEventListener('focus', onWindowFocus)
  onCleanup(() => window.removeEventListener('focus', onWindowFocus))
  const home = () => (setSettingsOpen(false), setActive(undefined), setShown(undefined))
  /** The session the settings were opened from, to go back to. */
  let beforeSettings: string | undefined
  const openSettings = () => {
    if (settingsOpen()) return
    beforeSettings = active()
    setActive(undefined)
    setSettingsOpen(true)
  }
  const closeSettings = () => {
    setSettingsOpen(false)
    checkModels()
    if (beforeSettings && sessions[beforeSettings]) select(beforeSettings)
  }
  const [drafts, setDrafts] = createStore<Record<string, string>>({})
  /** Each draft's pasted images, kept until sent (an undo may bring a marker back). */
  const [draftImages, setDraftImages] = createStore<Record<string, PastedImage[]>>({})
  /** Per session: why its last message was not taken (it is back in the box). */
  const [failures, setFailures] = createStore<Record<string, string>>({})
  /**
   * A message being edited, per session: in the message input, what follows hidden; `draft` and
   * `images`: the draft set aside meanwhile, back once sent or cancelled.
   */
  const [editing, setEditing] = createStore<
    Record<string, { id: string; after: number; compacted: boolean; draft: string; images: PastedImage[] }>
  >({})
  const startEdit = (session: string, id: string) => {
    const items = views.get(session)?.transcript.items ?? []
    const at = items.findIndex((item) => item.kind === 'user' && item.id === id)
    const item = items[at]
    if (!item || item.kind !== 'user') return
    const later = items.slice(at + 1)
    // The draft set aside only once: editing another message keeps it.
    const saved = editing[session] ?? { draft: drafts[session] ?? '', images: [...(draftImages[session] ?? [])] }
    setEditing(session, {
      id,
      after: later.filter((one) => one.kind === 'user' || one.kind === 'assistant').length,
      compacted: later.some((one) => one.kind === 'compaction'),
      draft: saved.draft,
      images: saved.images,
    })
    setDrafts(session, toDraft(item.text))
    setDraftImages(session, (item.images ?? []).flatMap((image) => fromShown(image) ?? []))
    const pane = paneOf(session)
    pane.stick = true
    queueMicrotask(() => {
      if (pane.scroller) pane.scroller.scrollTop = pane.scroller.scrollHeight
      pane.input?.focus()
      pane.input?.setSelectionRange(pane.input.value.length, pane.input.value.length)
    })
  }
  /** Ends an edit (cancelled or sent): the draft set aside comes back. */
  const endEdit = (session: string) => {
    const was = editing[session]
    if (!was) return
    setEditing(session, undefined!)
    setDrafts(session, was.draft)
    setDraftImages(session, was.images)
    queueMicrotask(() => paneOf(session).input?.focus())
  }
  const [lists, setLists] = createStore<Record<string, Lists>>({})
  const views = new Map<string, View>()

  /** Newest first. */
  const ordered = createMemo(() => Object.values(sessions).sort((a, b) => b.updated.localeCompare(a.updated)))
  const current = () => (active() ? sessions[active()!] : undefined)
  const running = () => ['starting', 'running', 'approval', 'question'].includes(current()?.status ?? '')

  const viewOf = (id: string): View => {
    let view = views.get(id)
    if (!view) {
      const [transcript, setTranscript] = createStore(emptyTranscript())
      const created: View = {
        transcript,
        apply: (numbered) => setTranscript(produce((draft) => fold(draft, numbered))),
        held: [],
      }
      views.set(id, created)
      // Not read (moka's host gone meanwhile): said, and what came live is shown rather than held for ever.
      void call(api.since(id, 0), 'Could not read the conversation').then((past) => {
        past?.forEach(created.apply)
        created.held?.forEach(created.apply)
        created.held = undefined
      })
      view = created
    }
    return view
  }

  /** Each open chat's own: its scroller, whether it keeps to the bottom, its message input. */
  const panes = new Map<string, { scroller?: HTMLDivElement; stick: boolean; input?: HTMLTextAreaElement }>()
  const paneOf = (id: string) => {
    let pane = panes.get(id)
    if (!pane) panes.set(id, (pane = { stick: true }))
    return pane
  }
  /** The message input of the chat in focus. */
  const inputOf = () => (active() ? panes.get(active()!)?.input : undefined)

  /** Asks moka for the project's lists; again each time a picker opens (servers come and go). */
  const loadLists = (given: Project) => {
    const path = projectKey(given)
    // A plain object: a session's project is the store's proxy, which IPC cannot copy.
    const project = { host: given.host, path: given.path }
    // A moka that restarts meanwhile (a setting changed) fails it: the lists stay as they were.
    const kept = () => {}
    void api.choices(project, 'models').then(({ items, error }) => setLists(path, { models: items as ModelChoice[], error }), kept)
    void api.choices(project, 'roles').then(({ items }) => setLists(path, { roles: items as NamedChoice[] }), kept)
    void api.choices(project, 'sandboxes').then(({ items }) => setLists(path, { sandboxes: items as NamedChoice[] }), kept)
  }
  /** The session's role's own color, if it has one (its outline, its name in the picker). */
  const roleColor = (session: SessionInfo) => {
    const roles = lists[projectKey(session.project)]?.roles
    const name = session.settings.role ?? roles?.find((item) => item.default)?.name
    return roles?.find((item) => item.name === name)?.color
  }
  const configure = (id: string, change: Change) => {
    // A refused change (a turn started meanwhile) changes nothing, and says so; a failed restart is in the events.
    void call(api.configure(id, change), 'Not changed')
  }

  const select = (id: string) => {
    const project = sessions[id]?.project
    if (!project) return
    if (!lists[projectKey(project)]) loadLists(project)
    setSettingsOpen(false)
    // Its tab, in its project's layout: shown where it is, else opened in the focused group.
    const key = projectKey(project)
    setShown(key)
    updateLayout(key, (layout) => openTab(layout, { kind: 'chat', id }))
    setActive(id)
    paneOf(id).stick = true
    queueMicrotask(() => paneOf(id).input?.focus())
  }

  onMount(async () => {
    const offEvent = api.onEvent((id, numbered) => {
      const known = views.get(id)
      if (!known) return
      if (known.held) known.held.push(numbered)
      else known.apply(numbered)
    })
    const offSession = api.onSession((info) => {
      setOutOfReach(info.id, undefined!)
      setSessions(info.id, reconcile(info))
    })
    // eslint-disable-next-line solid/reactivity -- an IPC event handler, run on each event
    const offRemoved = api.onRemoved((id, why) => {
      views.delete(id)
      // Its host out of reach: its tab and draft stay, saying so, until it answers (then it is back, or gone for good).
      if (why === 'away') {
        const was = sessions[id]
        if (was) setOutOfReach(id, { title: was.setup ? 'Sandbox setup' : was.title || 'New session', host: was.project.host })
        setSessions(id, undefined!)
        return
      }
      setDrafts(id, undefined!)
      setDraftImages(id, undefined!)
      setEditing(id, undefined!)
      setSessions(id, undefined!)
      // Its tab closes, in every project; nothing left on screen: back home.
      setLayouts((all) => Object.fromEntries(Object.entries(all).map(([key, one]) => [key, closeWhere(one, (tab) => tab.kind === 'chat' && tab.id === id)])))
      if (shown() && !layout()?.groups.some((group) => group.tabs.length)) home()
      else if (active() === id) settleActive()
    })
    // A host reached: its sessions are listed (they came before this); tabs of those gone close.
    const reached = (now: Record<string, HostState>) => {
      const before = hosts()
      setHosts(now)
      for (const [host, state] of Object.entries(now)) if (state.state === 'ready' && before[host]?.state !== 'ready') pruneChats(host)
    }
    const offHosts = api.onHosts(reached)
    void api.hosts().then(reached)
    const offProjects = api.onProjects((list) => {
      setProjects(list)
      // The sessions of a project shown again come back.
      void api.sessions().then((all) => setSessions(reconcile(Object.fromEntries(all.map((info) => [info.id, info])))))
    })
    // A notification was clicked: its session.
    // eslint-disable-next-line solid/reactivity -- an IPC event handler, run on each click
    const offShow = api.onShow((id) => {
      if (sessions[id]) select(id)
    })
    // Ctrl+W: the tab in the focused group closes (the window does not).
    // eslint-disable-next-line solid/reactivity -- an IPC event handler, run on each Ctrl+W
    const offCloseTab = api.onCloseTab(() => {
      // In a terminal, Ctrl+W is the shell's (delete a word).
      const terminal = terminalHasFocus()
      if (terminal) return void api.writeTerminal(terminal, '\x17')
      const tab = focusedTab()
      if (tab && !settingsOpen()) closeTabKey(picked()[0] ?? tabKey(tab))
    })
    const offTerminalExit = api.onTerminalExit(terminalEnded)
    // Terminals end with the app: tabs kept from an earlier run go.
    void api.terminals().then((running) => {
      const known = new Set(running.map((one) => one.id))
      setLayouts((all) =>
        Object.fromEntries(Object.entries(all).map(([project, one]) => [project, closeWhere(one, (tab) => tab.kind === 'terminal' && !known.has(tab.id))])),
      )
      for (const one of running) if (one.exit !== undefined) terminalEnded(one.id, one.exit)
    })
    const offChime = api.onChime(chime)
    const offPrefs = api.onPrefs(setPrefs)
    void api.prefs().then(setPrefs)
    onCleanup(() => {
      offChime()
      offPrefs()
      offShow()
      offCloseTab()
      offTerminalExit()
      offEvent()
      offSession()
      offRemoved()
      offProjects()
      offHosts()
    })
    const [list, all] = await Promise.all([api.projects(), api.sessions()])
    setProjects(list)
    setSessions(Object.fromEntries(all.map((info) => [info.id, info])))
    pruneChats('local')
    // No session opens by itself: the window starts on the home page.
  })

  /**
   * The chat tabs, kept from an earlier run, whose session the core does not
   * have (gone while the app was closed) close, in `host`'s projects: once
   * its sessions are listed (this machine's at start, a remote host's once
   * reached).
   */
  const pruneChats = (host: string) => {
    // Read once, now that the host's sessions are listed.
    const listed = untrack(() => new Set(projects().map(projectKey)))
    const gone = (id: string) => untrack(() => !sessions[id])
    setLayouts((all) =>
      Object.fromEntries(
        Object.entries(all).map(([key, one]) => [
          key,
          // A hidden project's sessions are not listed, not gone: its tabs wait for it to be shown again.
          hostOfKey(key) === host && listed.has(key) ? closeWhere(one, (tab) => tab.kind === 'chat' && gone(tab.id)) : one,
        ]),
      ),
    )
  }

  const create = async (project: Project) => {
    const info = await call(api.create(project), 'Could not start a session')
    if (!info) return
    setSessions(info.id, info)
    select(info.id)
  }
  /**
   * A sandbox setup session from session `from`, or a project with none (to
   * change `sandbox`, else a new one): opened, its input ready (`text`, else
   * a start for a change).
   */
  const setup = async (from: string | Project, sandbox?: string, text?: string) => {
    let info: SessionInfo
    try {
      // A plain copy: a project from the store is a proxy, which IPC cannot copy.
      info = await api.setup(typeof from === 'string' ? from : { host: from.host, path: from.path }, sandbox)
    } catch (error) {
      // A remote host that does not answer, most likely: say so, never nothing.
      failed('Could not start the sandbox setup', error)
      return
    }
    setSessions(info.id, info)
    const draft = text ?? (sandbox ? `Change the sandbox ${sandbox}: ` : undefined)
    if (draft) setDrafts(info.id, draft)
    select(info.id)
    queueMicrotask(() => {
      const area = paneOf(info.id).input
      area?.setSelectionRange(area.value.length, area.value.length)
    })
  }
  /**
   * The session a setup session on `host` starts from (its project, model):
   * the one the settings were opened from if it is there, else the latest
   * there. None: no session on that machine yet.
   */
  const setupFrom = (host: string): string | Project | undefined => {
    const usable = (session?: SessionInfo) =>
      !!session && !session.setup && session.project.host === host && projects().some((one) => projectKey(one) === projectKey(session.project))
    const before = beforeSettings ? sessions[beforeSettings] : undefined
    if (usable(before)) return before!.id
    // No session there: the project on screen if it is that machine's, else its first.
    const there = projects().filter((one) => one.host === host)
    return ordered().find((session) => usable(session))?.id ?? there.find((one) => projectKey(one) === shown()) ?? there[0]
  }
  /** "Use it": the sandbox goes to the session the setup came from, which is shown. */
  const useSandbox = async (id: string, name: string) => {
    const origin = await call(api.useSandbox(id, name), 'Could not use the sandbox')
    if (origin && sessions[origin]) select(origin)
  }
  /** Ctrl+O, the home's and the sidebar's "Open a project": the folder picker. */
  const [pickingFolder, setPickingFolder] = createSignal(false)
  const openProject = () => setPickingFolder(true)
  const openFolder = async (path: string) => {
    const project = await api.openProject(path)
    setPickingFolder(false)
    await create(project)
  }
  /** Where the picker starts: beside the last local project opened (its parent), else the home. */
  const pickerStart = () => {
    const last = [...projects()].reverse().find((project) => project.host === 'local')
    const parent = last?.path.replace(/\/[^/]+\/?$/, '')
    return parent ? `${parent}/` : '~/'
  }
  /** Hides a project (nothing deleted); asks first only when one of its sessions has a turn running (it stops). */
  const hideProject = async (project: Project) => {
    const name = project.path.split('/').filter(Boolean).at(-1)
    const running = Object.values(sessions).some(
      (session) => projectKey(session.project) === projectKey(project) && sessionState(session) === 'running',
    )
    if (running && !(await ask(`Hide ${name}? Its running turns stop; its sessions stay.`, 'Hide'))) return
    if ((await call(api.removeProject(project).then(() => true), `Could not hide ${name}`)) === undefined) return
    if (shown() === projectKey(project)) home()
  }
  /** Deletes a project's sessions for good (confirmed in the sidebar) and hides it. */
  const deleteProject = async (project: Project) => {
    if (shown() === projectKey(project)) home()
    await call(api.deleteProject(project), 'Could not delete')
  }
  const stop = () => {
    const id = active()
    if (id && running()) void call(api.stop(id), 'Could not stop')
  }

  const onKey = (event: KeyboardEvent) => {
    // An editor's own Escape (its search, a selection), not the chat's stop.
    if (event.key === 'Escape' && (event.target as Element | null)?.closest?.('.editor-host')) return
    // Taken already: by a menu, a dialog or a field that closes with it (each says so with preventDefault).
    if (event.key === 'Escape' && event.defaultPrevented) return
    if (event.key === 'Escape') {
      if (picked().length) unpick()
      else if (settingsOpen()) closeSettings()
      else if (active() && editing[active()!] && !running()) endEdit(active()!)
      else stop()
    }
    // Ctrl+S: saves the file shown in the focused group (its editor saves itself when it has the focus).
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 's' && !(event.target as Element | null)?.closest?.('.editor-host')) {
      event.preventDefault()
      const tab = focusedTab()
      const project = shown()
      if (tab?.kind === 'file' && project && !settingsOpen())
        void saveEditor(editorKey(project, tab.path)).then((saved) => saved && setRefresh((count) => count + 1))
    }
    // Ctrl+`: a new terminal in the project on screen; Ctrl+Shift+`: in one of its sandboxes (a menu).
    if (event.ctrlKey && (event.key === '`' || event.code === 'Backquote')) {
      event.preventDefault()
      if (shown() && !settingsOpen()) {
        if (event.shiftKey) askTerminal()
        else void openTerminal()
      }
    }
    // Ctrl+Tab / Ctrl+Shift+Tab: the next / previous tab of the focused group, round.
    if (event.ctrlKey && event.key === 'Tab') {
      event.preventDefault()
      const now = layout()
      const group = now?.groups[now.focused]
      const shownKey = group && shownTab(group)
      if (!settingsOpen() && group && shownKey && group.tabs.length > 1) {
        const keys = group.tabs.map(tabKey)
        const at = keys.indexOf(tabKey(shownKey))
        showTabKey(keys[(at + (event.shiftKey ? -1 : 1) + keys.length) % keys.length]!)
      }
    }
    // Ctrl+\: the shown tab into a new group on the right (when its group holds another). By the key's place, as
    // VS Code: where \ is on a US keyboard (Ctrl+* on a French one, no AltGr).
    if (event.ctrlKey && event.code === 'Backslash') {
      event.preventDefault()
      const now = layout()
      const group = now?.groups[now.focused]
      const tab = group && shownTab(group)
      if (!settingsOpen() && now && tab && group.tabs.length > 1 && now.groups.length < MAX_GROUPS) dropTab(tabKey(tab), now.focused, 'right')
    }
    // Ctrl+0: home.
    if (event.ctrlKey && event.key === '0') {
      event.preventDefault()
      home()
    }
    // Ctrl+,: settings.
    if (event.ctrlKey && event.key === ',') {
      event.preventDefault()
      if (settingsOpen()) closeSettings()
      else openSettings()
    }
    // Ctrl+B: the right panel, the last one shown (with a session on screen).
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'b') {
      event.preventDefault()
      if (shown() && !settingsOpen()) openPanel(panel() ? null : (localStorage.getItem('panel-last') as PanelKind | null) ?? 'files')
    }
    // Ctrl+O: open a project (a folder of this machine); Ctrl+Shift+O: a remote one.
    if (event.ctrlKey && event.key.toLowerCase() === 'o') {
      event.preventDefault()
      if (event.shiftKey) {
        setPickingFolder(false)
        setRemoteOpen((open) => !open)
      } else {
        setRemoteOpen(false)
        setPickingFolder((open) => !open)
      }
    }
    // Ctrl+E: open a file of the project (with a session on screen).
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'e') {
      event.preventDefault()
      if (shown() && !settingsOpen()) setQuickOpen((open) => !open)
    }
    // Ctrl+H: the sidebar.
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'h') {
      event.preventDefault()
      setSidebarShown((shown) => !shown)
      localStorage.setItem('sidebar-hidden', sidebarShown() ? '' : '1')
    }
    // Ctrl+W: the main process takes it first (the window must not close); this is in case it did not.
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'w') {
      event.preventDefault()
      const tab = focusedTab()
      if (tab && !settingsOpen()) closeTabKey(picked()[0] ?? tabKey(tab))
    }
    // Ctrl+1 … 9: the sidebar's sessions, in order.
    if (event.ctrlKey && /^[1-9]$/.test(event.key)) {
      const target = ordered()[Number(event.key) - 1]
      if (target) {
        event.preventDefault()
        select(target.id)
      }
    }
  }
  window.addEventListener('keydown', onKey)
  onCleanup(() => window.removeEventListener('keydown', onKey))

  // Another app has the focus: the composer dims, though its text keeps the focus.
  const [away, setAway] = createSignal(!document.hasFocus())
  const onBlur = () => setAway(true)
  const onFocus = () => setAway(false)
  window.addEventListener('blur', onBlur)
  window.addEventListener('focus', onFocus)
  onCleanup(() => {
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('focus', onFocus)
  })

  // The accent of the settings, over the stylesheet's.
  createEffect(() => document.documentElement.style.setProperty('--color-accent', accentColor(prefs())))
  // The panes' lines and the side panels' background, over the stylesheet's.
  createEffect(() => {
    const root = document.documentElement.style
    root.setProperty('--color-divider', prefs().dividerColor)
    root.setProperty('--divider-width', `${prefs().dividerWidth}px`)
    root.setProperty('--color-side', prefs().sideColor)
  })
  // The text sizes: the chat, the trail, code, a file in a tab (the sidebar and the panel scale theirs).
  createEffect(() => {
    const root = document.documentElement.style
    const sizes = prefs().textSizes
    root.setProperty('--chat-size', `${sizes.chat}px`)
    root.setProperty('--trail-size', `${sizes.trail}px`)
    root.setProperty('--code-size', `${sizes.code}px`)
    root.setProperty('--file-size', `${sizes.file}px`)
  })
  createEffect(() => document.documentElement.style.setProperty('--code-line', String(prefs().codeLineHeight / 100)))
  // The fonts of the settings, the bundled ones behind them.
  createEffect(() => {
    const root = document.documentElement.style
    const { fontUi, fontMono } = prefs()
    if (fontUi) root.setProperty('--font-ui', `"${fontUi}", 'Ubuntu', system-ui, sans-serif`)
    else root.removeProperty('--font-ui')
    if (fontMono) root.setProperty('--font-mono', `"${fontMono}", 'Ubuntu Mono', ui-monospace, monospace`)
    else root.removeProperty('--font-mono')
  })

  // The code theme of the settings.
  createEffect(() => setCodeTheme(prefs().codeTheme))
  createEffect(() => document.documentElement.setAttribute('data-chat-width', prefs().chatWidth))

  // The core calls the user for any session but the one they are looking at.
  createEffect(() => void api.view(away() ? null : (active() ?? null)))

  // Zoomed in or out (the pixel ratio changes): the new zoom shows a moment at the top right.
  const [zoom, setZoom] = createSignal<number>()
  let zoomKnown: number | undefined
  let zoomHide: ReturnType<typeof setTimeout> | undefined
  void api.zoom().then((percent) => (zoomKnown = percent))
  let ratio = window.devicePixelRatio
  const onResize = () => {
    if (window.devicePixelRatio === ratio) return
    ratio = window.devicePixelRatio
    void api.zoom().then((percent) => {
      // A move to a screen of another scale changes the ratio, not the zoom.
      if (percent === zoomKnown) return
      zoomKnown = percent
      setZoom(percent)
      clearTimeout(zoomHide)
      zoomHide = setTimeout(() => setZoom(undefined), 1200)
    })
  }
  window.addEventListener('resize', onResize)
  onCleanup(() => {
    window.removeEventListener('resize', onResize)
    clearTimeout(zoomHide)
  })

  // The sidebar's width, dragged by its edge, kept between runs.
  const [width, setWidth] = createSignal(Number(localStorage.getItem('sidebar-width')) || 256)
  const resize = (event: PointerEvent) => {
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) =>
      setWidth(Math.round(Math.min(480, Math.max(180, prefs().sidebarSide === 'right' ? window.innerWidth - moved.clientX : moved.clientX))))
    const done = () => {
      handle.removeEventListener('pointermove', move)
      localStorage.setItem('sidebar-width', String(width()))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', done, { once: true })
  }

  // Ctrl+H hides the sidebar, kept between runs.
  const [sidebarShown, setSidebarShown] = createSignal(localStorage.getItem('sidebar-hidden') !== '1')

  // The right panel: which one is open (kept between runs) and its width, dragged by its left edge.
  const PANEL_WIDTH = 260
  const STRIP_WIDTH = 40
  const [panel, setPanel] = createSignal((localStorage.getItem('panel') as PanelKind | null) || null)
  const openPanel = (kind: PanelKind | null) => {
    setPanel(kind)
    localStorage.setItem('panel', kind ?? '')
    if (kind) localStorage.setItem('panel-last', kind)
  }
  const [panelWidth, setPanelWidth] = createSignal(Number(localStorage.getItem('panel-width')) || PANEL_WIDTH)
  const resizePanel = (event: PointerEvent) => {
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) =>
      setPanelWidth(
        Math.round(
          Math.min(480, Math.max(180, prefs().sidebarSide === 'right' ? moved.clientX - STRIP_WIDTH : window.innerWidth - STRIP_WIDTH - moved.clientX)),
        ),
      )
    const done = () => {
      handle.removeEventListener('pointermove', move)
      localStorage.setItem('panel-width', String(panelWidth()))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', done, { once: true })
  }

  // The project on screen, and each project's tabs (layout.ts), kept between runs.
  const [shown, setShown] = createSignal<string>()
  const [layouts, setLayouts] = createSignal<Record<string, Layout>>(
    (() => {
      try {
        const stored = JSON.parse(localStorage.getItem('layouts') ?? '{}') as Record<string, unknown>
        return Object.fromEntries(Object.entries(stored).flatMap(([key, value]) => (readLayout(value) ? [[key, readLayout(value)!]] : [])))
      } catch {
        return {}
      }
    })(),
  )
  createEffect(() => localStorage.setItem('layouts', JSON.stringify(layouts())))
  const updateLayout = (key: string, change: (layout: Layout) => Layout) =>
    setLayouts((all) => ({ ...all, [key]: change(all[key] ?? emptyLayout()) }))
  const layout = () => (shown() ? layouts()[shown()!] : undefined)
  const shownProject = () => projects().find((project) => projectKey(project) === shown())
  /**
   * A chat of the project on screen, for what the core reads through one
   * (files, git): the one in focus, else the project's latest.
   */
  const projectSession = () => {
    const key = shown()
    if (!key) return undefined
    if (current() && projectKey(current()!.project) === key) return current()!.id
    return ordered().find((session) => projectKey(session.project) === key)?.id
  }
  /**
   * Shows a project, as a click on one of its chats does: its tabs as they
   * were (its latest chat opened when it has none), its right panel.
   */
  const showProject = (project: Project) => {
    const key = projectKey(project)
    setSettingsOpen(false)
    setShown(key)
    if (layouts()[key]?.groups.some((group) => group.tabs.length)) {
      settleActive()
      if (!lists[key]) loadLists(project)
      return
    }
    const latest = ordered().find((session) => projectKey(session.project) === key)
    if (latest) select(latest.id)
    else setActive(undefined)
  }
  /** Which role or sandbox a config tab unfolds (a new object each time: opened again, unfolded again). */
  const [configFocus, setConfigFocus] = createSignal<{ roles?: ConfigFocus; sandboxes?: ConfigFocus }>({})
  const openConfig = (page: 'roles' | 'sandboxes', focus?: ConfigFocus) => {
    if (focus) setConfigFocus((now) => ({ ...now, [page]: { ...focus } }))
    openView({ kind: 'config', page })
  }
  /** moka's config was saved: its lists are dropped, the project's asked again. */
  const mokaSaved = () => {
    setLists(reconcile({}))
    const project = shownProject()
    if (project) loadLists(project)
  }
  // The project on screen: its lists (roles, sandboxes) asked for once.
  createEffect(() => {
    const project = shownProject()
    if (project && !untrack(() => lists[projectKey(project)])) loadLists(project)
  })
  /** Opens a file or a diff in the focused group of the project on screen (as VS Code: one group until a tab is dragged). */
  const openView = (tab: Tab) => {
    const key = shown()
    if (key) updateLayout(key, (now) => openTab(now, tab))
  }
  /** The sandboxes of the project on screen: a terminal can open in any of them. */
  const projectSandboxes = () => {
    const key = shown()
    return (key && lists[key]?.sandboxes) || []
  }
  /** The terminal icon's menu (its right-click, Ctrl+Shift+`): a terminal on the host or in a sandbox. */
  const [terminalMenu, setTerminalMenu] = createSignal<{ x: number; y: number }>()
  /** Opens that menu beside the strip's terminal icon. */
  const askTerminal = () => {
    const button = document.querySelector('[aria-label="New terminal"]')
    if (!button) return
    const at = button.getBoundingClientRect()
    setTerminalMenu({ x: prefs().sidebarSide === 'right' ? at.right + 4 : at.left - 212, y: at.top })
  }
  /** When each terminal of this window opened: one that ends right away stays, to show why. */
  const terminalOpened = new Map<string, number>()
  /** Opens a terminal in the project on screen, in its focused group; in `sandbox` when given. */
  const openTerminal = async (sandbox?: string) => {
    const project = shownProject()
    const key = shown()
    if (!project || !key) return
    try {
      const id = await api.openTerminal(project, 80, 24, sandbox)
      terminalOpened.set(id, Date.now())
      updateLayout(key, (now) => openTab(now, { kind: 'terminal', id, n: nextTerminal(now), ...(sandbox && { sandbox }) }))
    } catch (error) {
      failed('No terminal', error)
    }
  }
  // A file's editor whose tab is gone lets its text go.
  let editorsOpen = new Set<string>()
  createEffect(() => {
    const now = new Set(
      Object.entries(layouts()).flatMap(([key, one]) =>
        one.groups.flatMap((group) => group.tabs.flatMap((tab) => (tab.kind === 'file' ? [editorKey(key, tab.path)] : []))),
      ),
    )
    for (const key of editorsOpen) if (!now.has(key)) disposeEditor(key)
    editorsOpen = now
  })
  // The window closing (or reloading) with unsaved files: the main process asks first.
  createEffect(() => void api.setUnsaved(dirtyKeys().length))
  // A terminal whose tab is gone (closed, its project hidden) ends: its shell gets a hangup.
  let terminalsOpen = new Set<string>()
  createEffect(() => {
    const now = new Set(Object.values(layouts()).flatMap((one) => terminalIds(one)))
    for (const id of terminalsOpen) {
      if (now.has(id)) continue
      void api.closeTerminal(id).catch(() => {})
      disposeTerminal(id)
    }
    terminalsOpen = now
  })
  /**
   * A shell that exited: its tab closes, as VS Code's, whatever its code (bash's `exit` often
   * ends with the last command's). One that could not start (125 to 127, none, or ended within
   * 3 s: a sandbox not built…) stays to show why.
   */
  const terminalEnded = (id: string, code: number | null) => {
    const opened = terminalOpened.get(id)
    terminalOpened.delete(id)
    if (code === null || (code >= 125 && code <= 127) || (opened !== undefined && Date.now() - opened < 3000)) return
    const key = `terminal:${id}`
    setLayouts((all) => Object.fromEntries(Object.entries(all).map(([project, one]) => [project, closeWhere(one, (tab) => tabKey(tab) === key)])))
    if (shown() && !layout()?.groups.some((group) => group.tabs.length)) return home()
    settleActive()
  }

  /** The file tree changed the project: open files follow a move, close with a delete; all is read again. */
  const filesChanged = (change: { moved?: [string, string]; deleted?: string }) => {
    const key = shown()
    if (key && change.moved) {
      const [from, to] = change.moved
      // Open editors follow, their unsaved text with them.
      for (const tab of layout()?.groups.flatMap((group) => group.tabs) ?? [])
        if (tab.kind === 'file' && within(tab.path, from)) {
          const path = to + tab.path.slice(from.length)
          moveEditor(editorKey(key, tab.path), editorKey(key, path), path)
        }
      updateLayout(key, (now) => movePaths(now, from, to))
    }
    if (key && change.deleted) {
      const gone = change.deleted
      updateLayout(key, (now) => closeWhere(now, (tab) => (tab.kind === 'file' || tab.kind === 'diff') && within(tab.path, gone)))
      settleActive()
    }
    setRefresh((count) => count + 1)
  }
  /** The tab shown in the focused group. */
  const focusedTab = () => {
    const now = layout()
    return now ? shownTab(now.groups[now.focused]) : undefined
  }
  /** After the layout changed: the chat in focus is the focused group's, else one still open, else none. */
  const settleActive = () => {
    const now = layout()
    const tab = focusedTab()
    if (tab?.kind === 'chat') return setActive(tab.id)
    const open = openChats(now)
    if (active() && open.includes(active()!)) return
    const visible = now?.groups.map((group) => shownTab(group)).find((one) => one?.kind === 'chat')
    setActive(visible?.kind === 'chat' ? visible.id : open[0])
  }
  const focusGroupAt = (index: number) => {
    const key = shown()
    if (!key || layout()?.focused === index) {
      const tab = focusedTab()
      if (tab?.kind === 'chat' && active() !== tab.id) setActive(tab.id)
      return
    }
    updateLayout(key, (now) => focusGroup(now, index))
    settleActive()
  }
  const showTabKey = (key: string) => {
    const project = shown()
    if (!project) return
    updateLayout(project, (now) => showTab(now, key))
    settleActive()
    const tab = focusedTab()
    if (tab?.kind === 'chat') {
      paneOf(tab.id).stick = true
      queueMicrotask(() => paneOf(tab.id).input?.focus())
    }
  }
  /** Asking what to do with unsaved files whose tabs close. */
  const [askingSave, setAskingSave] = createSignal<{ names: string[]; answer: (answer: SaveAnswer) => void }>()
  /**
   * The editors of `keys` with unsaved text: asked first (save them, let them
   * go, or keep the tabs). True: the tabs may close.
   */
  const settleUnsaved = async (keys: string[]): Promise<boolean> => {
    const unsaved = keys.filter(isDirty)
    if (!unsaved.length) return true
    const answer = await new Promise<SaveAnswer>((resolve) =>
      setAskingSave({ names: unsaved.map((key) => baseName(key.split('\n')[1] ?? key)), answer: resolve }),
    )
    setAskingSave(undefined)
    if (answer === 'cancel') return false
    if (answer === 'discard') return true
    for (const key of unsaved) if (!(await saveEditor(key))) return false
    setRefresh((count) => count + 1)
    return true
  }
  /** Closes a tab (a chat goes on; only its tab closes); an unsaved file's asks first. No tab left: home. */
  const closeTabKey = async (key: string) => {
    const project = shown()
    if (!project) return
    // A picked tab closes with the others picked (Shift+click, Ctrl+click).
    const keys = picked().includes(key) ? picked() : [key]
    const files = keys.filter((one) => one.startsWith('file:')).map((one) => editorKey(project, one.slice('file:'.length)))
    if (!(await settleUnsaved(files))) return
    unpick()
    updateLayout(project, (now) => closeWhere(now, (tab) => keys.includes(tabKey(tab))))
    if (!layout()?.groups.some((group) => group.tabs.length)) return home()
    settleActive()
  }
  /**
   * Tabs picked to close together, in one group: Shift+click picks from the
   * shown tab (or the last picked) to the one clicked, Ctrl+click adds or
   * takes one; a plain click or Esc lets them go.
   */
  const [picked, setPicked] = createSignal<string[]>([])
  let pickedFrom: string | undefined
  const unpick = () => {
    setPicked([])
    pickedFrom = undefined
  }
  // Another project on screen: nothing picked (its tabs may share keys, a file's path).
  createEffect(on(shown, () => unpick(), { defer: true }))
  const pickTab = (keys: string[], key: string, shownKey: string | undefined, range: boolean) => {
    // Another group: its own picking, from scratch.
    const now = picked().filter((one) => keys.includes(one))
    const from = (pickedFrom && keys.includes(pickedFrom) ? pickedFrom : undefined) ?? shownKey ?? key
    if (range) {
      const [first, last] = [keys.indexOf(from), keys.indexOf(key)].sort((x, y) => x - y) as [number, number]
      setPicked(keys.slice(first, last + 1))
      pickedFrom = from
      return
    }
    const start = now.length ? now : shownKey ? [shownKey] : []
    setPicked(start.includes(key) ? start.filter((one) => one !== key) : [...start, key])
    pickedFrom = key
  }
  const dropTab = (key: string, group: number, side: 'left' | 'right' | 'center', index?: number) => {
    const project = shown()
    if (!project) return
    updateLayout(project, (now) => moveTab(now, key, group, side, index))
    settleActive()
  }
  // Each project's chats that are running: one that stops ends a turn, and what it changed is read again.
  const [refresh, setRefresh] = createSignal(0)
  const runningHere = createMemo(() =>
    ordered()
      .filter((session) => projectKey(session.project) === shown() && ['starting', 'running', 'approval', 'question'].includes(session.status))
      .map((session) => session.id)
      .join(' '),
  )
  createEffect(
    on(
      runningHere,
      (now, before) => {
        if (before && before.split(' ').some((id) => !now.split(' ').includes(id))) setRefresh((count) => count + 1)
      },
      { defer: true },
    ),
  )
  /** Per tab: markdown shown as its source, and a count that reads it again. */
  const [tabState, setTabState] = createStore<Record<string, { source?: boolean; again: number }>>({})

  /** A path as the agent wrote it (relative or absolute), opened as a view when it is in the project. */
  const openFile = (path: string) => {
    const project = shownProject()
    const relative = project && projectRelative(path, project.path)
    if (relative) openView({ kind: 'file', path: relative })
  }
  // The project's files (git's list, else a walk), asked once per project and turn: is a path one of them?
  const known = new Map<string, Promise<Set<string>>>()
  createEffect(on(refresh, () => known.clear(), { defer: true }))
  const isFile = async (path: string) => {
    const project = shownProject()
    const relative = project && projectRelative(path, project.path)
    if (!project || !relative) return false
    const key = projectKey(project)
    let files = known.get(key)
    if (!files) {
      files = api.files({ host: project.host, path: project.path }).then((list) => new Set(list), () => new Set<string>())
      known.set(key, files)
    }
    return (await files).has(relative)
  }
  const [quickOpen, setQuickOpen] = createSignal(false)

  /** How a tab shows: a chat by its title and state, a file or a diff by its name. */
  const tabLook = (tab: Tab): TabLook => {
    if (tab.kind === 'chat') {
      const session = sessions[tab.id]
      const state = session ? sessionState(session) : 'none'
      const label = session?.setup ? 'Sandbox setup' : session?.title || outOfReach[tab.id]?.title || 'New session'
      return {
        label,
        title: label,
        icon: MessageSquare,
        tone: state === 'running' ? 'text-doing' : state === 'attention' ? 'text-attention' : undefined,
        // Its role's color, as its input's outline; else mokaccino's.
        color: (session && roleColor(session)) || TAB_COLORS.chat,
      }
    }
    if (tab.kind === 'config') {
      const roles = tab.page === 'roles'
      return {
        label: roles ? 'Roles' : 'Sandboxes',
        title: roles ? "moka's roles" : "moka's sandboxes",
        icon: roles ? UserCog : Shield,
        color: roles ? TAB_COLORS.roles : TAB_COLORS.sandboxes,
      }
    }
    if (tab.kind === 'terminal') {
      const label = tab.n > 1 ? `Terminal ${tab.n}` : 'Terminal'
      const where = tab.sandbox ? `the sandbox ${tab.sandbox}` : (shownProject()?.path ?? 'the project')
      return { label, title: `${label}, in ${where}`, icon: tab.sandbox ? Shield : SquareTerminal, color: tab.sandbox ? TAB_COLORS.sandboxes : TAB_COLORS.terminal }
    }
    if (tab.kind === 'diff') return { label: baseName(tab.path), title: `${tab.path}, against the last commit`, icon: GitCompareArrows, color: TAB_COLORS.diff }
    const shape = fileShape(tab.path)
    const project = shown()
    return {
      label: baseName(tab.path),
      title: tab.path,
      icon: shape === 'image' ? FileImage : FileText,
      color: TAB_COLORS[shape],
      dirty: !!project && isDirty(editorKey(project, tab.path)),
    }
  }
  /** A tab's body; one that throws (a host gone under a reading) shows why, the rest of the window goes on. */
  const tabContent = (tab: Tab): JSX.Element => <Guarded what={untrack(() => tabLook(tab).label)}>{tabBody(tab)}</Guarded>
  const tabBody = (tab: Tab): JSX.Element => {
    if (tab.kind === 'chat') return <ChatPane id={tab.id} />
    if (tab.kind === 'terminal')
      return (
        <TerminalView
          id={tab.id}
          fontFamily={prefs().fontMono ? `"${prefs().fontMono}", 'Ubuntu Mono', monospace` : "'Ubuntu Mono', monospace"}
          fontSize={prefs().textSizes.terminal}
          lineHeight={prefs().codeLineHeight / 100}
          accent={accentColor(prefs())}
          bold={prefs().terminalBold}
          colors={terminalColors(prefs())}
          focus={!settingsOpen() && !!focusedTab() && tabKey(focusedTab()!) === tabKey(tab)}
        />
      )
    if (tab.kind === 'config')
      return (
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div class="mx-auto flex max-w-[680px] flex-col gap-6 px-8 pt-8 pb-24">
            <Show
              when={tab.page === 'roles'}
              fallback={
                <MokaSandboxesPage
                  onSaved={mokaSaved}
                  sessions={ordered()}
                  hosts={hosts()}
                  canAgent={(host) => !!setupFrom(host)}
                  onAgent={(host, sandbox, text) => {
                    const from = setupFrom(host)
                    if (from) void setup(from, sandbox, text)
                  }}
                  focus={configFocus().sandboxes}
                />
              }
            >
              <MokaRolesPage prefs={prefs()} onSaved={mokaSaved} focus={configFocus().roles} />
            </Show>
          </div>
        </div>
      )
    const key = tabKey(tab)
    const project = shownProject()
    if (!project) return undefined
    const again = () => refresh() + (tabState[key]?.again ?? 0)
    if (tab.kind === 'diff') return <GitDiffView project={project} path={tab.path} refresh={again()} />
    return (
      <FileView
        project={project}
        path={tab.path}
        refresh={again()}
        source={!!tabState[key]?.source}
        focus={!settingsOpen() && !!focusedTab() && tabKey(focusedTab()!) === key}
        onSaved={() => setRefresh((count) => count + 1)}
      />
    )
  }
  /** The shown tab's buttons, at the end of its row. */
  const tabActions = (tab: Tab): JSX.Element => {
    if (tab.kind === 'chat' || tab.kind === 'config' || tab.kind === 'terminal') return undefined
    const key = tabKey(tab)
    const markdown = tab.kind === 'file' && fileShape(tab.path) === 'markdown'
    return (
      <>
        <Show when={markdown}>
          <RowButton
            title={tabState[key]?.source ? 'Show it rendered' : 'Show its source'}
            onClick={() => setTabState(key, (now) => ({ again: now?.again ?? 0, source: !now?.source }))}
          >
            {tabState[key]?.source ? <BookOpen size={14} /> : <Code size={14} />}
          </RowButton>
        </Show>
        <Show when={tab.kind === 'diff'}>
          <RowButton title="Open the file" onClick={() => openView({ kind: 'file', path: tab.kind === 'diff' ? tab.path : '' })}>
            <FileText size={14} />
          </RowButton>
        </Show>
        <RowButton title="Read it again" onClick={() => setTabState(key, (now) => ({ ...now, again: (now?.again ?? 0) + 1 }))}>
          <RefreshCw size={13} />
        </RowButton>
      </>
    )
  }
  /** Drags the edge between groups `left` and `left + 1`. */
  const resizeGroupsAt = (event: PointerEvent, left: number) => {
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const right = handle.parentElement!
    const both = right.getBoundingClientRect().width + (right.previousElementSibling?.getBoundingClientRect().width ?? 0)
    const start = event.clientX
    const before = layout()
    const project = shown()
    if (!before || !project) return
    const move = (moved: PointerEvent) => updateLayout(project, () => resizeGroups(before, left, (moved.clientX - start) / both))
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', () => handle.removeEventListener('pointermove', move), { once: true })
  }

  /** A chat in its tab: its transcript, what waits for the user, its message input. One per open tab. */
  function ChatPane(p: { id: string }) {
    const session = () => sessions[p.id]!
    const chat = () => viewOf(p.id)
    const busy = () => ['starting', 'running', 'approval', 'question'].includes(sessions[p.id]?.status ?? '')
    const pend = () => waiting(chat().transcript)
    const answer = () => answerings()[p.id] ?? null
    // eslint-disable-next-line solid/reactivity -- a pane is made for one chat; another chat, another pane
    const pane = paneOf(p.id)
    let root!: HTMLDivElement
    /** The transcript is scrolled to its end (else "Jump to the latest"). */
    const [atEnd, setAtEnd] = createSignal(true)
    const [scroller, setScroller] = createSignal<HTMLDivElement>()
    /** The messages you sent, as shown (an edit hides those after the one edited). */
    const sent = createMemo(() => {
      const items = chat()?.transcript.items ?? []
      const cut = editing[p.id]?.id
      const at = cut ? items.findIndex((item) => item.kind === 'user' && item.id === cut) : -1
      return (at < 0 ? items : items.slice(0, at)).flatMap((item) => (item.kind === 'user' ? [item.text] : []))
    })
    const toEnd = () => {
      const element = pane.scroller
      if (!element) return
      pane.stick = true
      element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' })
    }
    return (
      <div ref={root} class="chat-pane flex min-h-0 flex-1 flex-col">
        <Show when={!sessions[p.id] && outOfReach[p.id]}>
          {(gone) => (
            <p role="status" class="m-auto max-w-md p-8 text-center text-label text-muted">
              {gone().host} is out of reach: this chat comes back when it answers.
            </p>
          )}
        </Show>
        <Show when={sessions[p.id]}>
        {/* The transcript fades into the black above the composer as it scrolls. */}
        <div class="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={(element) => {
              pane.scroller = element
              setScroller(element)
              const observer = new ResizeObserver(() => {
                if (pane.stick) element.scrollTop = element.scrollHeight
              })
              queueMicrotask(() => element.firstElementChild && observer.observe(element.firstElementChild))
              onCleanup(() => observer.disconnect())
            }}
            class="mr-1.5 flex-1 overflow-y-auto"
            onScroll={() => {
              if (!pane.scroller) return
              pane.stick = pane.scroller.scrollHeight - pane.scroller.scrollTop - pane.scroller.clientHeight < 40
              setAtEnd(pane.stick)
            }}
          >
            <div>
              <Show
                when={chat()?.transcript.items.length}
                fallback={
                  <div class="pt-[30vh] text-center text-muted">
                    <div class="text-text">{session().setup ? 'Sandbox setup' : session().title || 'New session'}</div>
                    <div class="font-mono text-small">{projectKey(session().project)}</div>
                    <Show when={session().setup}>
                      <div class="mx-auto mt-3 max-w-md text-label">
                        Describe the sandbox you need: the agent asks what it must, writes the files and builds the
                        image, asking before each command. Then use it in “
                        {(session().setup?.origin && sessions[session().setup!.origin!]?.title) || 'New session'}” in one click.
                      </div>
                    </Show>
                  </div>
                }
              >
                <ActionsProvider
                  value={{
                    busy,
                    edit: (message) => startEdit(session().id, message),
                    redo: (tool) => void call(api.redo(session().id, tool), 'Could not run it again'),
                    openFile,
                    isFile,
                  }}
                >
                  <Transcript transcript={chat()!.transcript} running={busy()} cut={editing[session().id]?.id} />
                </ActionsProvider>
              </Show>
              {/* A setup session: the sandboxes its turns made, to use or to fix. */}
              <Show when={!busy() && !editing[session().id] && session().setup?.changes.length}>
                <SetupCard
                  changes={session().setup!.changes}
                  origin={session().setup!.origin ? sessions[session().setup!.origin!] : undefined}
                  onUse={(name) => void useSandbox(session().id, name)}
                  onSend={(text) => {
                    setDrafts(session().id, text)
                    queueMicrotask(() => pane.input?.focus())
                  }}
                />
              </Show>
            </div>
          </div>
          <div class="pointer-events-none absolute right-3 bottom-0 left-0 h-10 bg-linear-to-t from-bg to-transparent" />
          <MessageMap scroller={scroller} messages={sent()} />
          {/* Scrolled up: a way back down, over the fade, above the composer. */}
          <Show when={!atEnd()}>
            <button
              type="button"
              class="pop absolute bottom-3 left-1/2 z-10 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-edge bg-panel px-3 text-small text-text shadow-lg shadow-black hover:bg-raised hover:text-bright"
              onClick={toEnd}
            >
              <ArrowDown size={13} />
              Jump to the latest
              {/* The turn still writes below. */}
              <Show when={busy()}>
                <span class="size-1.5 animate-pulse rounded-full bg-running" />
              </Show>
            </button>
          </Show>
        </div>
        {/* Sent while the turn runs, not read yet: apart, with a way to send at once. */}
        <Show when={chat()?.transcript.queued.length}>
          <QueuedMessages
            queued={chat()!.transcript.queued}
            waiting={!!pend()}
            onSendNow={() => void call(api.stop(session().id), 'Could not stop')}
          />
        </Show>
        <Show when={pend()}>
          {(now) => (
            <Pending
              waiting={now()}
              draft={!!drafts[session().id]?.trim()}
              onApprove={(tool) => void call(api.approve(session().id, tool), 'Not approved')}
              onDeny={(tool, reason) => void call(api.deny(session().id, tool, reason), 'Not denied')}
              onAnswer={(answers) => void call(api.answer(session().id, answers && cleanAnswers(answers)), 'Not answered')}
              onDone={() => pane.input?.focus()}
              focusInput={() => pane.input?.focus()}
              onAnswering={(binding) => setAnswerings((all) => ({ ...all, [p.id]: binding }))}
            />
          )}
        </Show>
        {/* moka's config was saved: this session's moka still has the old one. Restarting is up to the user. */}
        <Show when={session().stale}>
          <div class="px-4 pb-2">
            <div
              role="status"
              class="mx-auto flex chat-column items-center gap-2.5 rounded-box border border-line px-3 py-1.5 text-small text-muted"
            >
              <RefreshCw size={13} class="shrink-0" />
              <span class="flex-1">moka's config changed: restart this session to apply it. The conversation goes on.</span>
              <button
                type="button"
                class="button h-7"
                disabled={busy()}
                title={busy() ? 'After this turn' : "Restart this session's moka"}
                onClick={() => void call(api.restart(session().id), 'Not restarted')}
              >
                Restart
              </button>
            </div>
          </div>
        </Show>
        {/* A message being edited: what sending drops, and the way back. */}
        <Show when={editing[session().id]}>
          {(edit) => (
            <div class="px-4 pb-2">
              <div
                role="status"
                class="mx-auto flex chat-column items-center gap-2.5 rounded-box border border-line px-3 py-1.5 text-small text-muted"
              >
                <Pencil size={13} class="shrink-0" />
                <span class="flex-1">
                  {edit().after
                    ? `Editing a message: the ${edit().after === 1 ? 'message' : `${edit().after} messages`} after it will be discarded when you send.`
                    : 'Editing your last message.'}
                </span>
                <button type="button" class="button h-7" title="Cancel (Esc)" onClick={() => endEdit(session().id)}>
                  Cancel
                </button>
              </div>
            </div>
          )}
        </Show>
        <Input
          ref={(area) => (pane.input = area)}
          outline={roleColor(session())}
          answering={answer() ?? undefined}
          text={answer()?.text ?? drafts[session().id] ?? ''}
          onText={(text) => (answer() ? answer()!.setText(text) : setDrafts(session().id, text))}
          onTab={() => {
            const panel = root.querySelector<HTMLElement>('#pending')
            if (!panel) return false
            ;(panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus()
            return true
          }}
          running={busy()}
          placeholder={
            session().setup && !chat()?.transcript.items.length
              ? 'e.g. podman, Python 3.12 and uv, network on'
              : undefined
          }
          images={draftImages[session().id] ?? []}
          refused={
            answer()
              ? undefined
              : refusal(drafts[session().id] ?? '', modelOf(session().settings, lists[projectKey(session().project)]?.models))
          }
          onImage={(image) => setDraftImages(session().id, (list) => [...(list ?? []), image])}
          failed={failures[session().id]}
          onSend={(text, typed) => {
            const id = session().id
            // Plain objects: a store's proxies cannot be sent to the main process.
            const images = (draftImages[id] ?? []).map((image) => ({ ...image }))
            setFailures(id, undefined!)
            /** Not taken: the message back in the box (before what was typed since), and why. */
            const putBack = (error: unknown) => {
              const now = drafts[id] ?? ''
              setDrafts(id, now.trim() ? `${typed}\n\n${now}` : typed)
              setDraftImages(id, [...images, ...(draftImages[id] ?? []).filter((one) => !images.some((mine) => mine.n === one.n))])
              setFailures(id, errorText(error))
            }
            const edit = editing[id]
            if (edit) {
              const send = () => {
                pane.stick = true
                // The draft set aside comes back once the core took the edit; refused, the edit stays open.
                api.edit(id, edit.id, text, images).then(() => endEdit(id), putBack)
              }
              if (!edit.compacted) return void send()
              // Asked first, the text kept in the box meanwhile; yes: sent from there.
              void ask('This message was compacted: editing it drops the summary, and the messages it summed up are sent again.', 'Edit').then((yes) => {
                if (!yes) return
                if (drafts[id] === typed) setDrafts(id, '')
                send()
              })
              return false
            }
            setDraftImages(id, undefined!)
            api.prompt(id, text, images).catch(putBack)
          }}
          onFiles={() => api.files(session().id)}
          onStop={() => busy() && void call(api.stop(p.id), 'Could not stop')}
          footer={
            <SettingsRow
              session={session()}
              {...lists[projectKey(session().project)]}
              context={chat()?.transcript.context ?? null}
              estimated={chat()?.transcript.estimated ?? false}
              busy={busy()}
              onOpen={() => loadLists(session().project)}
              onChange={(change) => configure(session().id, change)}
              onCompact={() => void call(api.compact(session().id), 'Not compacted')}
              onSetup={(sandbox) => void setup(session().id, sandbox)}
              onManage={() => {
                setSettingsPage('sandboxes')
                openSettings()
              }}
            />
          }
        />
        </Show>
      </div>
    )
  }

  return (
    <div class={`flex h-full flex-col ${away() ? 'away' : ''}`}>
      {/* moka reaches no model (or some server fails): across the whole window, over everything. */}
      <ServerBanner
        status={modelStatus()}
        checking={checking()}
        onRetry={() => checkModels(true)}
        onServers={() => {
          setSettingsPage('servers')
          openSettings()
        }}
      />
      {/* The sidebar on the right (the setting): everything in the reverse order, the project panel on the left. */}
      <div class={`flex min-h-0 flex-1 overflow-hidden ${prefs().sidebarSide === 'right' ? 'flex-row-reverse' : ''}`}>
      {/* The settings cover the whole window: the sidebar is hidden (kept, with its state). */}
      <div class={settingsOpen() || !sidebarShown() ? 'hidden' : 'contents'}>
        <Sidebar
          side={prefs().sidebarSide}
          width={width()}
          onResize={resize}
          onResetWidth={() => (setWidth(256), localStorage.removeItem('sidebar-width'))}
          projects={projects()}
          sessions={ordered()}
          active={active()}
          onSelect={select}
          onCreate={(project) => void create(project)}
          onOpenProject={() => void openProject()}
          onOpenRemote={() => setRemoteOpen(true)}
          hosts={hosts()}
          onReach={(host) => void api.reach(host).catch(() => {})}
          onHideProject={(project) => void hideProject(project)}
          onDeleteProject={(project) => void deleteProject(project)}
          onRename={(id, title) => void call(api.rename(id, title), 'Not renamed')}
          onDelete={(id) => void call(api.remove(id), 'Not deleted')}
          onHome={home}
          shown={shown()}
          onShowProject={showProject}
          onShowPanel={(project, kind) => {
            showProject(project)
            openPanel(kind)
          }}
          page={settingsOpen() ? 'settings' : shown() ? 'session' : 'home'}
          few={prefs().sidebarSessions}
          scale={prefs().textSizes.sidebar / 16}
          drafted={(id) => !!drafts[id]?.trim()}
        />
      </div>
      <main class="flex min-w-0 flex-1">
        <Show
          when={!settingsOpen() && layout()?.groups.some((group) => group.tabs.length) && layout()}
          fallback={
            <Show
              when={!settingsOpen()}
              fallback={
                <SettingsPage
                  prefs={prefs()}
                  onChange={(change) => void call(api.setPrefs(change), 'Not saved')}
                  onMokaSaved={() => {
                    // moka's lists changed: dropped, and the open session's asked again now.
                    setLists(reconcile({}))
                    if (active() && sessions[active()!]) loadLists(sessions[active()!]!.project)
                    checkModels(true)
                  }}
                  status={modelStatus()}
                  checking={checking()}
                  onCheck={() => checkModels(true)}
                  onClose={closeSettings}
                  sessions={ordered()}
                  hosts={hosts()}
                  canAgent={(host) => !!setupFrom(host)}
                  onAgent={(host, sandbox, text) => {
                    const from = setupFrom(host)
                    if (from) void setup(from, sandbox, text)
                  }}
                />
              }
            >
              {/* A project on screen with no tab open: what to start with. */}
              <Show
                when={shownProject()}
                fallback={
                <Home
                  recent={prefs().recentSessions}
                  projects={projects()}
                  sessions={ordered()}
                  drafted={(id) => !!drafts[id]?.trim()}
                  onSelect={select}
                  onCreate={(project) => void create(project)}
                  onOpenProject={() => void openProject()}
                  onOpenRemote={() => setRemoteOpen(true)}
                  onSettings={(page) => {
                    if (page) setSettingsPage(page)
                    openSettings()
                  }}
                  hosts={hosts()}
                  status={modelStatus()}
                  checking={checking()}
                  onRetry={() => checkModels(true)}
                />
                }
              >
                {(project) => (
                  <div class="flex flex-1 flex-col items-center justify-center gap-3 text-muted">
                    <div class="text-read text-text">{baseName(project().path)}</div>
                    <button type="button" class="button h-8 gap-1.5" onClick={() => void create(project())}>
                      <Plus size={14} />
                      New session
                    </button>
                    <div class="text-small">Ctrl+E opens a file · Ctrl+B the right panel · Ctrl+` a terminal</div>
                  </div>
                )}
              </Show>
            </Show>
          }
        >
          {(now) => (
            <Index each={now().groups}>
              {(group, index) => (
                <div
                  class={`relative flex min-w-[240px] flex-col ${index ? 'divide-l' : ''}`}
                  ref={(element) => createEffect(() => element.style.setProperty('flex', `${group().size} 1 0px`))}
                >
                  {/* Between two groups: the sidebar's edge, which moves the split. */}
                  <Show when={index}>
                    <div
                      class="group/edge absolute top-0 bottom-0 -left-[4.5px] z-10 w-2 cursor-col-resize"
                      role="separator"
                      aria-orientation="vertical"
                      aria-label="Resize the groups"
                      onPointerDown={(event) => resizeGroupsAt(event, index - 1)}
                    >
                      <div class="mx-auto h-full w-0.5 transition-colors duration-150 group-hover/edge:bg-accent group-hover/edge:delay-200 group-active/edge:bg-accent group-active/edge:delay-0" />
                    </div>
                  </Show>
                  <Group
                    group={group()}
                    focused={now().focused === index}
                    split={now().groups.length > 1}
                    look={tabLook}
                    content={tabContent}
                    actions={tabActions}
                    onFocus={() => focusGroupAt(index)}
                    onShow={(key) => {
                      unpick()
                      showTabKey(key)
                    }}
                    onClose={closeTabKey}
                    picked={picked()}
                    onPick={(key, range) => {
                      const tabs = group().tabs.map(tabKey)
                      pickTab(tabs, key, group().active ?? tabs[0], range)
                    }}
                    onDrop={(key, side, at) => dropTab(key, index, side, at)}
                  />
                </div>
              )}
            </Index>
          )}
        </Show>
      </main>
      {/* The strip of icons at the edge opposite the sidebar (the settings; a project's panels), and its panel. */}
      <Show when={!settingsOpen()}>
        <RightBar
          side={prefs().sidebarSide === 'right' ? 'left' : 'right'}
          project={!!shown()}
          scale={prefs().textSizes.panel / 16}
          onSettings={openSettings}
          onTerminal={() => void openTerminal()}
          onTerminalMenu={(x, y) => setTerminalMenu({ x, y })}
          content={(kind) =>
            kind === 'sessions' ? (
              <Show when={shownProject()}>
                {(project) => (
                  <SessionsPanel
                    sessions={ordered().filter((session) => projectKey(session.project) === projectKey(project()))}
                    name={project().path.split('/').filter(Boolean).at(-1) ?? project().path}
                    ready={project().host === 'local' || hosts()[project().host]?.state === 'ready'}
                    active={active()}
                    onSelect={select}
                    onCreate={() => void create(project())}
                    onRename={(id, title) => void call(api.rename(id, title), 'Not renamed')}
                    onDelete={(id) => void call(api.remove(id), 'Not deleted')}
                    drafted={(id) => !!drafts[id]?.trim()}
                  />
                )}
              </Show>
            ) : kind === 'files' ? (
              <Show when={shownProject()} keyed>
                {(project) => (
                  <Guarded what="The files">
                    <FilesPanel
                      project={project}
                      root={project.path}
                      trash={prefs().deleteToTrash && shownProject()?.host === 'local'}
                      confirmPermanent={prefs().confirmPermanentDelete}
                      warnOver={prefs().bringWarn ? prefs().bringWarnMb * 1024 * 1024 : undefined}
                      current={focusedTab()?.kind === 'file' ? (focusedTab() as { path: string }).path : undefined}
                      onOpen={(path) => openView({ kind: 'file', path })}
                      refresh={refresh()}
                      onChanged={filesChanged}
                    />
                  </Guarded>
                )}
              </Show>
            ) : kind === 'changes' ? (
              <Show when={shownProject()} keyed>
                {(project) => (
                  <Guarded what="The changes">
                    <ChangesPanel
                      project={project}
                      current={focusedTab() && tabKey(focusedTab()!)}
                      onOpenDiff={(path) => openView({ kind: 'diff', path })}
                      refresh={refresh()}
                    />
                  </Guarded>
                )}
              </Show>
            ) : (
              <Show when={shownProject()} keyed>
                {(project) => (
                  <Guarded what="The role and sandbox">
                    <RolePanel
                      project={project}
                      onOpenRole={(focus) => openConfig('roles', focus)}
                      onOpenSandbox={(focus) => openConfig('sandboxes', focus)}
                      onCopy={(part, entry) => {
                        void call(copyToProject(part, entry, project, mokaSaved), 'Could not copy it').then((focus) => focus && openConfig(part, focus))
                      }}
                      onNewSandbox={() => void setup(projectSession() ?? project)}
                      onTerminal={(name) => void openTerminal(name)}
                    />
                  </Guarded>
                )}
              </Show>
            )
          }
          open={panel()}
          onOpen={openPanel}
          width={panelWidth()}
          onResize={resizePanel}
          onResetWidth={() => (setPanelWidth(PANEL_WIDTH), localStorage.removeItem('panel-width'))}
        />
      </Show>
      <Show when={zoom()}>
        <div
          role="status"
          class="pointer-events-none fixed top-3 right-3 z-50 rounded-ui border border-edge bg-panel px-2.5 py-1 font-mono text-small text-bright shadow-xl shadow-black"
        >
          {zoom()}%
        </div>
      </Show>
      <Show when={quickOpen() && shownProject()} keyed>
        {(where) => <Guarded what="Quick open"><QuickOpen where={where} onOpen={(path) => openView({ kind: 'file', path })} onClose={() => setQuickOpen(false)} /></Guarded>}
      </Show>
      <Lightbox />
      <Notices />
      <Show when={askingSave()}>{(ask) => <AskSave names={ask().names} onAnswer={(answer) => ask().answer(answer)} />}</Show>
      <Show when={terminalMenu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'New terminal', act: '', hint: 'Ctrl+`' },
              ...(projectSandboxes().length ? (['line'] as const) : []),
              ...projectSandboxes().map((sandbox) => ({ label: `In ${sandbox.name}`, act: sandbox.name })),
            ]}
            onAct={(name) => {
              setTerminalMenu(undefined)
              void openTerminal(name || undefined)
            }}
            onClose={() => setTerminalMenu(undefined)}
          />
        )}
      </Show>
      <MokaSetup />
      <Show when={pickingFolder()}>
        <FolderPicker
          start={pickerStart()}
          onOpen={(path) => openFolder(path)}
          onClose={() => setPickingFolder(false)}
        />
      </Show>
      <Show when={remoteOpen()}>
        <RemoteProject
          onClose={() => setRemoteOpen(false)}
          onAdded={(project) => {
            setRemoteOpen(false)
            void create(project)
          }}
        />
      </Show>
      </div>
    </div>
  )
}

/** Answers as sent: a mention in your own answer becomes its plain path, as in a message. */
function cleanAnswers(answers: Answers): Answers {
  return Object.fromEntries(
    Object.entries(answers).map(([id, answer]) => [id, { ...answer, text: unmention(answer.text) }]),
  )
}

/**
 * The tabs' icons, by kind (a chat in its role's color first): the
 * accents' hues, so each kind reads at a glance. A diff in `attention`, as a
 * changed file in the tree.
 */
const TAB_COLORS = {
  chat: ACCENTS.orange,
  markdown: ACCENTS.blue,
  text: ACCENTS.teal,
  image: ACCENTS.violet,
  pdf: '#ff6464',
  diff: '#f5c84c',
  roles: ACCENTS.blue,
  sandboxes: ACCENTS.green,
  terminal: '#d9d9d9',
} as const

/** A small icon button in a tab row. */
function RowButton(props: { title: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="flex h-7 w-7 items-center justify-center rounded-ui hover:bg-hover hover:text-text"
      title={props.title}
      aria-label={props.title}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
}
