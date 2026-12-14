import { Plus } from 'lucide-solid'
import { createEffect, createMemo, createSignal, Index, on, onCleanup, onMount, Show, untrack, type JSX } from 'solid-js'
import { createStore, produce, reconcile } from 'solid-js/store'
import { busyStatus, inTurn, accentColor, DEFAULT_PREFS, hostOfKey, projectKey, terminalColors, WORKTREE, type HostState, type ModelChoice, type NamedChoice, type PastedImage, type Prefs, type Project, type SessionInfo } from '../../shared'
import { AskSave, type SaveAnswer } from './components/AskSave'
import { ContextMenu } from './components/ContextMenu'
import { dirtyKeys, disposeEditor, editorKey, isDirty, moveEditor, saveEditor } from './components/Editor'
import { Lightbox } from './components/Lightbox'
import { MokaSetup } from './components/MokaSetup'
import { RemoteProject } from './components/RemoteProject'
import { type Change } from './components/SettingsRow'
import { fromShown, toDraft } from './images'
import { Home } from './components/Home'
import { SETTINGS_PAGES, SettingsPage, setSettingsPage, type PageId as SettingsPageId } from './components/SettingsPage'
import { type AnswerBinding } from './components/Pending'
import { PANELS, PanelButton, RightBar, type PanelKind } from './components/RightBar'
import { SessionsPanel } from './components/SessionsPanel'
import { FilesPanel } from './components/FilesPanel'
import { Guarded, Notices } from './components/Notices'
import { ask, call, failed, notify } from './notices'
import { RolePanel } from './components/RolePanel'
import { MokaRolesPage } from './components/MokaSettings'
import { askMachine, askMachinesAgain, blankSandbox, buildLine, SandboxTab } from './components/SandboxTab'
import { builds, buildKey, markShown, startBuild } from './sandbox-builds'
import { newSandbox, sandboxDraft, sandboxId } from './sandbox-edits'
import { Group, type TabLook } from './components/Group'
import { FileView } from './components/FileView'
import { ComparisonView } from './components/ComparisonView'
import { HistoryPanel } from './components/HistoryPanel'
import { FolderPicker } from './components/FolderPicker'
import { Palette } from './components/Palette'
import { defaultSandbox, terminalSandbox } from './default-sandboxes'
import { createSandboxControl, interrupts } from './sandbox-control'
import { hasContainers, readSandboxRuns, sandboxRun, sandboxRuns } from './sandbox-runs'
import { Tour, type TourStep } from './components/Tour'
import type { Command } from './commands'
import { ServerBanner } from './components/ServerBanner'
import type { MokaStatus } from '../../shared'
import { baseName, projectRelative, folderName } from './views'
import { closeWhere, emptyLayout, focusGroup, keepTab, MAX_GROUPS, movePaths, moveTab, openChats, openTab, readLayout, replaceTab, resizeGroups, showTab, shownTab, tabKey, within, type Layout, type Opening, type Tab } from './layout'
import { terminalHasFocus, TerminalView } from './components/TerminalView'
import { OutputView } from './components/OutputView'
import { Sidebar } from './components/Sidebar'
import { callSummary } from './tools'
import { emptyTranscript, findTool, fold } from './transcript'
import { chime } from './chime'
import { setCodeTheme } from './highlight'
import { api } from './api'
import { TabActions, tabLookOf } from './components/tab-look'
import { createTerminalTabs } from './terminal-tabs'
import { ChatPane, type ChatApp, type Edit, type Lists, type Pane, type View } from './components/ChatPane'
import { dragFrom } from './drag'
import { persisted, persistedNumber } from './persisted'
import { runShortcuts, type Shortcut } from './shortcuts'
import { type ConfigFocus, copyToProject, entryFile, loaded, saved } from './moka-config'
import { sessionState } from './components/SessionRow'

/**
 * Ctrl+W in the focused text field (a textarea or a text input), as in a
 * shell: the selection, else the word before the cursor and the spaces
 * after it, go (undoable). False when no such field has the focus, or it
 * is empty: the tab closes then.
 */
function deleteWordBefore(): boolean {
  const field = document.activeElement
  const typed =
    field instanceof HTMLTextAreaElement ||
    (field instanceof HTMLInputElement && ['text', 'search'].includes(field.type))
  if (!typed || field.readOnly || field.disabled || !field.value) return false
  const end = field.selectionEnd ?? field.value.length
  let start = field.selectionStart ?? end
  if (start === end) start = field.value.slice(0, end).replace(/\S*\s*$/, '').length
  // The cursor at the start: nothing before it to delete (the tab stays: the field has text).
  if (start === end) return true
  field.setSelectionRange(start, end)
  // A delete as typed: the input event fires, and Ctrl+Z brings it back.
  document.execCommand('delete')
  return true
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
  /** Opens the settings (at `page`, else where they were left). */
  const openSettings = (page?: SettingsPageId) => {
    if (page) setSettingsPage(page)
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
  const [editing, setEditing] = createStore<Record<string, Edit>>({})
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
  const running = () => busyStatus(current()?.status)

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
  const panes = new Map<string, Pane>()
  const paneOf = (id: string) => {
    let pane = panes.get(id)
    if (!pane) panes.set(id, (pane = { stick: true }))
    return pane
  }
  /** The message input of the chat in focus. */
  const inputOf = () => (active() ? panes.get(active()!)?.input : undefined)

  /** Asks moka for the project's lists; again each time a picker opens (servers come and go). */
  const loadLists = (project: Project) => {
    const path = projectKey(project)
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

  /** Shows chat `id` in its tab: as a preview, unless `keep` (a chat just made: making it is using it). */
  const select = (id: string, keep = false) => {
    const project = sessions[id]?.project
    if (!project) return
    if (!lists[projectKey(project)]) loadLists(project)
    setSettingsOpen(false)
    // Its tab, in its project's layout: shown where it is, else opened in the focused group.
    const key = projectKey(project)
    setShown(key)
    const how = opening(key, keep)
    updateLayout(key, (layout) => openTab(layout, { kind: 'chat', id }, undefined, how))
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
    // eslint-disable-next-line solid/reactivity -- an IPC event handler, run on each update
    const offSession = api.onSession((info) => {
      // A setup session's turn ended: its images may be built now.
      if (info.setup && inTurn(sessions[info.id]?.status) && !inTurn(info.status)) askMachinesAgain()
      // Started, ended, a turn begun or done: its sandbox's container may have started.
      if (sessions[info.id]?.status !== info.status) readRunsSoon(info.project)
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
      // Its tab closes, in every project; the project stays on screen, even with no tab left.
      setLayouts((all) => Object.fromEntries(Object.entries(all).map(([key, one]) => [key, closeWhere(one, (tab) => (tab.kind === 'chat' && tab.id === id) || (tab.kind === 'output' && tab.session === id))])))
      if (active() === id) settleActive()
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
      // In a text field with text (the message input), as in a shell: the word before the cursor goes.
      if (deleteWordBefore()) return
      const tab = focusedTab()
      if (tab && !settingsOpen()) closeTabKey(picked()[0] ?? tabKey(tab))
    })
    const offTerminalExit = api.onTerminalExit((id, code) => {
      terminals.ended(id, code)
      const project = shownProject()
      if (project) readRunsSoon(project)
    })
    // The project on screen's containers, now and then (one may stop by itself, idle).
    const runsTimer = setInterval(() => {
      const project = shownProject()
      if (project && document.hasFocus() && sandboxRuns(project)?.some((run) => hasContainers(run.type))) void readSandboxRuns(project)
    }, 30_000)
    onCleanup(() => clearInterval(runsTimer))
    void terminals.adopt()
    const offChime = api.onChime(chime)
    const offPrefs = api.onPrefs(setPrefs)
    void api.prefs().then(setPrefs)
    // moka's config changed on disk (the agent of a setup session, a hand edit): the pickers' lists and the images, asked again.
    const offMoka = api.onMokaChanged(() => {
      refreshLists()
      askMachinesAgain()
      // A sandbox file changed: its container may be outdated now.
      const project = shownProject()
      if (project) readRunsSoon(project)
    })
    onCleanup(() => {
      offMoka()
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
          hostOfKey(key) === host && listed.has(key) ? closeWhere(one, (tab) => (tab.kind === 'chat' && gone(tab.id)) || (tab.kind === 'output' && gone(tab.session))) : one,
        ]),
      ),
    )
  }

  const create = async (project: Project) => {
    const info = await call(api.create(project), 'Could not start a session')
    if (!info) return
    setSessions(info.id, info)
    select(info.id, true)
  }
  /**
   * A sandbox setup session from session `from`, or a project with none (to
   * change `sandbox`, else a new one): opened, its input ready (`text`, else
   * a start for a change).
   */
  /** A sandbox setup session, from `from`: about `sandbox` (else a new one); `text` in its input, or sent at once (`send`). */
  const setup = async (from: string | Project, sandbox?: string, text?: string, send = false) => {
    let info: SessionInfo
    try {
      info = await api.setup(from, sandbox)
    } catch (error) {
      // A remote host that does not answer, most likely: say so, never nothing.
      failed('Could not start the sandbox setup', error)
      return
    }
    setSessions(info.id, info)
    if (send && text) {
      select(info.id, true)
      void call(api.prompt(info.id, text, []), 'Not sent')
      return
    }
    const draft = text ?? (sandbox ? `Change the sandbox ${sandbox}: ` : undefined)
    if (draft) setDrafts(info.id, draft)
    select(info.id, true)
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
    const name = folderName(project.path)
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

  /** Only with a project on screen and the settings closed. */
  const inProject = () => !!shown() && !settingsOpen()
  const inEditor = (event: { target?: unknown }) => !!(event.target as Element | null)?.closest?.('.editor-host')
  /** Ctrl+\ moves the shown tab to a new group; Ctrl+Tab goes round the group's tabs. */
  const focusedGroup = () => {
    const now = layout()
    const group = now?.groups[now.focused]
    const tab = group && shownTab(group)
    return now && group && tab && !settingsOpen() ? { now, group, tab } : undefined
  }
  // What the shortcuts and the commands share.
  /** Saves the file shown in the focused group. */
  const saveFocused = () => {
    const tab = focusedTab()
    const project = shown()
    if (tab?.kind === 'file' && project && !settingsOpen())
      void saveEditor(editorKey(project, tab.path)).then((saved) => saved && setRefresh((count) => count + 1))
  }
  /** The next (or `back`, previous) tab of the focused group, round. */
  const nextTab = (back = false) => {
    const at = focusedGroup()
    if (!at || at.group.tabs.length < 2) return
    const keys = at.group.tabs.map(tabKey)
    const index = keys.indexOf(tabKey(at.tab))
    showTabKey(keys[(index + (back ? -1 : 1) + keys.length) % keys.length]!)
  }
  /** The shown tab into a new group on the right (when its group holds another). */
  const splitRight = () => {
    const at = focusedGroup()
    if (at && at.group.tabs.length > 1 && at.now.groups.length < MAX_GROUPS) dropTab(tabKey(at.tab), at.now.focused, 'right')
  }
  const togglePanel = () => void (inProject() && openPanel(panel() ? null : lastPanel()))
  const pickFolder = () => {
    setRemoteOpen(false)
    setPickingFolder((open) => !open)
  }
  const openRemote = () => {
    setPickingFolder(false)
    setRemoteOpen((open) => !open)
  }
  const closeFocused = () => {
    const tab = focusedTab()
    if (tab && !settingsOpen()) void closeTabKey(picked()[0] ?? tabKey(tab))
  }
  const SHORTCUTS: Shortcut[] = [
    {
      // Ctrl+S: the file shown in the focused group (its editor saves itself when it has the focus).
      keys: 'Ctrl+S',
      run: (event) => {
        if (inEditor(event)) return false
        saveFocused()
      },
    },
    {
      // Ctrl+`: a new terminal in the project on screen; Ctrl+Shift+`: in one of its sandboxes (a menu).
      keys: ['Ctrl+Any+`', 'Ctrl+Any+[Backquote]'],
      run: (event) => {
        if (!inProject()) return
        if (event.shiftKey) askTerminal()
        else void openTerminal()
      },
    },
    {
      // Ctrl+Tab / Ctrl+Shift+Tab: the next / previous tab of the focused group, round.
      keys: 'Ctrl+Any+Tab',
      run: (event) => nextTab(event.shiftKey),
    },
    {
      // Ctrl+\: the shown tab into a new group on the right (when its group holds another), by the key's place
      // (Ctrl+* on a French keyboard, no AltGr).
      keys: 'Ctrl+Any+[Backslash]',
      run: () => splitRight(),
    },
    { keys: 'Ctrl+Any+0', run: () => home() },
    { keys: 'Ctrl+Any+,', run: () => (settingsOpen() ? closeSettings() : openSettings()) },
    {
      // Ctrl+B: the right panel, the last one shown.
      keys: 'Ctrl+B',
      run: () => togglePanel(),
    },
    {
      // Ctrl+O: open a project (a folder of this machine); Ctrl+Shift+O: a remote one.
      keys: 'Ctrl+O',
      run: () => pickFolder(),
    },
    { keys: 'Ctrl+Shift+O', run: () => openRemote() },
    // Ctrl+E: open a file of the project; Ctrl+P (Ctrl+Shift+P, as VS Code's): run a command.
    { keys: 'Ctrl+E', run: () => void (inProject() && setPalette((open) => (open ? undefined : 'files'))) },
    { keys: ['Ctrl+P', 'Ctrl+Shift+P'], run: () => setPalette((open) => (open ? undefined : 'commands')) },
    // Ctrl+H: the sidebar.
    { keys: 'Ctrl+H', run: () => sidebarHidden.set(!sidebarHidden()) },
    {
      // Ctrl+W: the main process takes it first (the window must not close); this is in case it did not.
      keys: 'Ctrl+W',
      run: () => closeFocused(),
    },
    // Ctrl+1 … 9: the sidebar's sessions, in order (taken only when there is one).
    ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(
      (n): Shortcut => ({
        keys: `Ctrl+Any+${n}`,
        run: () => {
          const target = ordered()[n - 1]
          if (!target) return false
          select(target.id)
        },
      }),
    ),
  ]
  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      // An editor's own Escape (its search, a selection), not the chat's stop; or taken already by a menu,
      // a dialog or a field that closes with it (each says so with preventDefault).
      if (inEditor(event) || event.defaultPrevented) return
      if (picked().length) unpick()
      else if (settingsOpen()) closeSettings()
      else if (active() && editing[active()!] && !running()) endEdit(active()!)
      else stop()
      return
    }
    runShortcuts(event, SHORTCUTS)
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

  /** A side's width as dragged: whole pixels, 180 to 480. */
  const widthAt = (pixels: number) => Math.round(Math.min(480, Math.max(180, pixels)))
  // The sidebar's width, dragged by its edge, kept between runs.
  const width = persistedNumber('sidebar-width', 256)
  const resize = (event: PointerEvent) =>
    // eslint-disable-next-line solid/reactivity -- a pointer move handler
    dragFrom(event, (moved) => width.set(widthAt(prefs().sidebarSide === 'right' ? window.innerWidth - moved.clientX : moved.clientX)))

  // Ctrl+H hides the sidebar, kept between runs.
  const sidebarHidden = persisted('sidebar-hidden', false, (text) => text === '1', { write: (hidden) => (hidden ? '1' : '') })
  const sidebarShown = () => !sidebarHidden()

  // The right panel: which one is open, the last one opened (Ctrl+B opens it again), its width dragged by its edge.
  const PANEL_WIDTH = 260
  const STRIP_WIDTH = 40
  // 'session' was the roles and sandboxes together (split 2026-12-12): its sandboxes now.
  // Older names: 'session' (the sandboxes), 'changes' (gone: its uncommitted changes are History's top row).
  const asPanel = (text: string) =>
    text === 'session' ? 'sandboxes' : text === 'changes' ? 'history' : text ? (text as PanelKind) : undefined
  const panel = persisted<PanelKind | null>('panel', null, asPanel, { write: (kind) => kind ?? '' })
  const lastPanel = persisted<PanelKind>('panel-last', 'files', asPanel, { write: String })
  const openPanel = (kind: PanelKind | null) => {
    panel.set(kind)
    if (kind) lastPanel.set(kind)
  }
  const panelWidth = persistedNumber('panel-width', PANEL_WIDTH)
  const resizePanel = (event: PointerEvent) =>
    // eslint-disable-next-line solid/reactivity -- a pointer move handler
    dragFrom(event, (moved) =>
      panelWidth.set(widthAt(prefs().sidebarSide === 'right' ? moved.clientX - STRIP_WIDTH : window.innerWidth - STRIP_WIDTH - moved.clientX)),
    )

  // The project on screen, and each project's tabs (layout.ts), kept between runs.
  const [shown, setShown] = createSignal<string>()
  const layouts = persisted<Record<string, Layout>>('layouts', {}, (text) => {
    const stored = JSON.parse(text) as Record<string, unknown>
    return Object.fromEntries(Object.entries(stored).flatMap(([key, value]) => (readLayout(value) ? [[key, readLayout(value)!]] : [])))
  })
  const setLayouts = (change: (all: Record<string, Layout>) => Record<string, Layout>) => layouts.set(change(layouts()))
  const updateLayout = (key: string, change: (layout: Layout) => Layout) =>
    setLayouts((all) => ({ ...all, [key]: change(all[key] ?? emptyLayout()) }))
  const layout = () => (shown() ? layouts()[shown()!] : undefined)
  const shownProject = () => projects().find((project) => projectKey(project) === shown())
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
    // No tab open in it: none is opened (not its latest chat); its own page.
    setActive(undefined)
    // Nothing was open in it: the panel last used (Files at first) helps find something, unless one is open already.
    if (!panel()) openPanel(lastPanel())
  }
  /** Which role or sandbox a config tab unfolds (a new object each time: opened again, unfolded again). */
  const [configFocus, setConfigFocus] = createSignal<{ roles?: ConfigFocus }>({})
  const openConfig = (page: 'roles', focus?: ConfigFocus) => {
    if (focus) setConfigFocus((now) => ({ ...now, [page]: { ...focus } }))
    openView({ kind: 'config', page }, true)
  }
  /**
   * Sandboxes (FOUNDATIONAL_DECISIONS.md, 2026-12-13): the panel lists
   * them, each opens in its own tab, the one place to edit it.
   */
  const openSandbox = (id: string) => openView({ kind: 'sandbox', id }, true)
  /** A sandbox by name and, for a project's own, its project in moka's config: its tab. */
  const openSandboxAt = (focus: ConfigFocus) =>
    openSandbox(entryFile('sandboxes', { name: focus.name, scope: focus.project ? 'local' : 'global', project: focus.project }))
  /** The sandbox `name` as the project on screen sees it (its own first, as moka): its tab. */
  const openSandboxNamed = (name: string) => {
    const all = saved.sandboxes ?? []
    const path = shownProject()?.path
    const own = all.find((one) => one.name === name && one.scope === 'local' && loaded()?.sandboxFiles[sandboxId(one)]?.projectPath === path)
    const found = own ?? all.find((one) => one.name === name && one.scope === 'global')
    if (found) openSandbox(sandboxId(found))
  }
  /** The panel's "+": a new sandbox, empty or described to the agent. */
  const [newSandboxMenu, setNewSandboxMenu] = createSignal<{ x: number; y: number }>()
  /** New sandbox tabs whose agent field takes the focus (described to the agent). */
  const askFirst = new Set<string>()
  /** A new sandbox, in its tab; `describe`: to the agent, its field focused. */
  const createSandbox = (describe = false) => {
    const id = newSandbox(blankSandbox())
    if (describe) askFirst.add(id)
    openSandbox(id)
  }
  /** Moves a sandbox's tab to its saved id (renamed, or new and saved). */
  const moveSandboxTab = (from: string, to: string) => {
    const key = shown()
    if (key) updateLayout(key, (now) => replaceTab(now, `sandbox:${from}`, { kind: 'sandbox', id: to }))
  }
  /** Builds a sandbox's image on `host`, in a terminal out of sight (the tab shows "building…"). */
  const buildSandbox = async (id: string, sandbox: Parameters<typeof buildLine>[0], host: string) => {
    const project = shownProject()
    const line = buildLine(sandbox, host)
    if (!project || !line) return
    let terminal: string
    try {
      terminal = await terminals.start(project)
    } catch (error) {
      failed('Could not build', error)
      return
    }
    const key = buildKey(id, host)
    startBuild(key, terminal, line, (code) => {
      askMachine(host)
      if (code !== 0 && !builds[key]?.shown) notify(`The build of ${sandbox.name} failed: its output is a click away, in its tab.`)
    })
  }
  /** A build's terminal, as a tab. */
  const showBuild = (key: string) => {
    const build = builds[key]
    const project = shownProject()
    if (!build || !project) return
    if (!build.shown) {
      const id = key.slice(0, key.lastIndexOf('@'))
      terminals.reveal(project, build.terminal, `Build ${sandboxDraft(id)?.name ?? ''}`.trim())
      markShown(key)
    } else showTabKey(`terminal:${build.terminal}`)
  }
  /**
   * moka's config was saved (the settings, a config tab, a copy into a
   * project): its lists are dropped, asked again now for the project on
   * screen and the open chat's, and the servers are checked again.
   */
  const mokaSaved = () => {
    refreshLists()
    checkModels(true)
  }
  /** The lists dropped, asked again for the project on screen and the open chat's. */
  const refreshLists = () => {
    setLists(reconcile({}))
    const open = [shownProject(), active() ? sessions[active()!]?.project : undefined].filter((one): one is Project => !!one)
    for (const project of new Map(open.map((one) => [projectKey(one), one])).values()) loadLists(project)
  }
  // The project on screen: its lists (roles, sandboxes) asked for once.
  createEffect(() => {
    const project = shownProject()
    if (project && !untrack(() => lists[projectKey(project)])) loadLists(project)
  })
  /**
   * A tab of `project` that may not be replaced as a preview: a file with
   * unsaved text, a chat whose turn runs (a message was sent: it is used).
   */
  const held = (project: string) => (key: string): boolean =>
    key.startsWith('file:')
      ? isDirty(editorKey(project, key.slice('file:'.length)))
      : key.startsWith('chat:') && busyStatus(sessions[key.slice('chat:'.length)]?.status)
  /** How a tab of `project` opens: a preview (the setting), unless `keep`. */
  const opening = (project: string, keep = false): Opening => ({ preview: prefs().previewTabs && !keep, held: held(project) })
  // A preview used (edited, a message sent) is kept.
  createEffect(() => {
    for (const [project, layout] of Object.entries(layouts())) {
      for (const group of layout.groups) {
        if (group.preview && held(project)(group.preview)) updateLayout(project, (now) => keepTab(now, group.preview!))
      }
    }
  })
  /** Opens a file or a diff in the focused group of the project on screen (as VS Code: one group until a tab is dragged); `keep`: not as a preview. */
  const openView = (tab: Tab, keep = false) => {
    const key = shown()
    if (!key) return
    const how = opening(key, keep)
    updateLayout(key, (now) => openTab(now, tab, undefined, how))
  }
  const keepTabKey = (key: string) => {
    const project = shown()
    if (project) updateLayout(project, (now) => keepTab(now, key))
  }
  /** The sandboxes of the project on screen: a terminal can open in any of them. */
  const projectSandboxes = () => {
    const key = shown()
    return (key && lists[key]?.sandboxes) || []
  }
  /** The terminal icon's menu (its right-click, Ctrl+Shift+`): a terminal on the host or in a sandbox. */
  const [terminalMenu, setTerminalMenu] = createSignal<{ x: number; y: number }>()
  /** The strip's terminal button (RightBar's), to open that menu beside it. */
  let terminalButton: HTMLButtonElement | undefined
  const askTerminal = () => {
    if (!terminalButton?.isConnected) return
    const at = terminalButton.getBoundingClientRect()
    setTerminalMenu({ x: prefs().sidebarSide === 'right' ? at.right + 4 : at.left - 212, y: at.top })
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

  /** Tabs closed: the chat in focus settles; no tab left in the project on screen, home. */
  /** A tab closed: the project stays on screen, its panel open, even with no tab left (its own page then). */
  const afterClose = () => settleActive()
  const terminals = createTerminalTabs({ layouts, setLayouts, closed: afterClose })
  /** The sandboxes as they run: who uses each, Start, Stop, Restart (FOUNDATIONAL_DECISIONS.md, 2026-12-14). */
  const sandboxes = createSandboxControl({
    sessions: ordered,
    defaultOf: (project) => defaultSandbox(project),
    terminalsIn: (project, name) =>
      (layouts()[projectKey(project)]?.groups ?? []).flatMap((group) =>
        group.tabs.flatMap((tab) => (tab.kind === 'terminal' && tab.sandbox === name && !terminals.stoppedWithSandbox(tab.id) ? [tab.id] : [])),
      ),
    stopping: (ids) => terminals.stopping(ids),
    failed,
  })
  /** The sandbox `project` runs in, active (its container runs); undefined: none, or not read yet. */
  const sandboxActive = (project: Project): boolean | undefined => {
    const name = defaultSandbox(project)
    if (!name || !sandboxRuns(project)) return undefined
    return sandboxes.active(project, name, sandboxRun(project, name)?.type)
  }
  /** Git runs on the machine, not in the project's sandbox: its container is stopped (git does not start it). */
  const gitNote = (project: Project): string | undefined => {
    const name = defaultSandbox(project)
    const run = name ? sandboxRun(project, name) : undefined
    if (!run || !hasContainers(run.type) || run.containers.some((one) => one.running)) return undefined
    return `git on this machine: ${name} is stopped`
  }
  /** The palette's Start, Stop, Restart: on the project's sandbox; what would be interrupted asked first. */
  const sandboxByCommand = async (action: 'start' | 'stop' | 'restart') => {
    const project = shownProject()
    const name = project && defaultSandbox(project)
    if (!project || !name) return
    const parts = action === 'start' ? [] : interrupts(sandboxes.use(project, name), action)
    if (action !== 'start' && parts.length && !(await ask(`${action === 'stop' ? 'Stop' : 'Restart'} ${name}? Interrupts ${parts.join(', ')}.`, `${action === 'stop' ? 'Stop' : 'Restart'} anyway`))) return
    await sandboxes.act(project, name, sandboxRun(project, name)?.type, action)
  }
  /** A project's sandboxes read again soon (once for many changes together). */
  const soon = new Map<string, ReturnType<typeof setTimeout>>()
  const readRunsSoon = (project: Project) => {
    const key = projectKey(project)
    clearTimeout(soon.get(key))
    soon.set(key, setTimeout(() => (soon.delete(key), void readSandboxRuns(project)), 800))
  }
  /** A new terminal in the project: in `sandbox`; null: on this machine; none said: where the project's start (`terminalSandbox`). */
  const openTerminal = async (sandbox?: string | null) => {
    const project = shownProject()
    if (!project) return
    await terminals.open(project, sandbox === undefined ? terminalSandbox(project) : (sandbox ?? undefined))
    readRunsSoon(project)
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
      updateLayout(key, (now) => closeWhere(now, (tab) => tab.kind === 'file' && within(tab.path, gone)))
      settleActive()
    }
    setRefresh((count) => count + 1)
  }
  /** The tab shown in the focused group. */
  const focusedTab = () => {
    const now = layout()
    return now ? shownTab(now.groups[now.focused]) : undefined
  }
  /** What the History panel marks: the commit the focused tab shows, or the two it compares. */
  const historyMarks = () => {
    const tab = focusedTab()
    return tab?.kind === 'commit' ? { commit: tab.hash } : tab?.kind === 'compare' ? { base: tab.base, compared: tab.compared } : {}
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
    afterClose()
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
      .filter((session) => projectKey(session.project) === shown() && busyStatus(session.status))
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

  /** Chat `session`'s bash call `call`, in a terminal tab beside (kept: asked for on purpose). */
  const openOutput = (session: string, call: string) => openView({ kind: 'output', session, call }, true)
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
      files = api.files(project).then((list) => new Set(list), () => new Set<string>())
      known.set(key, files)
    }
    return (await files).has(relative)
  }
  /** The palette (Ctrl+E files, Ctrl+P commands), or none. */
  const [palette, setPalette] = createSignal<'files' | 'commands'>()
  /**
   * The palette's commands (Ctrl+P), by group; each with its shortcut when it
   * has one (the table above binds it). Only those that can run are listed.
   */
  /** Why a command of the project cannot run: none on screen, or the settings over it. */
  const needsProject = () => (shown() && settingsOpen() ? 'Close the settings first' : 'Open a project first')
  const COMMANDS: Command[] = [
    { id: 'file.open', why: needsProject, group: 'Go', label: 'Open a file…', keys: 'Ctrl+E', when: inProject, run: () => setPalette('files') },
    { id: 'home', group: 'Go', label: 'Home', keys: 'Ctrl+0', run: () => home() },
    { id: 'session.new', why: needsProject, group: 'Session', label: 'New session', also: 'chat', when: () => inProject() && !!shownProject(), run: () => void create(shownProject()!) },
    { id: 'session.stop', why: 'No turn is running', group: 'Session', label: 'Stop the turn', keys: 'Escape', when: () => !!active() && running(), run: () => stop() },
    {
      id: 'session.compact', why: 'Open a session, between turns',
      group: 'Session',
      label: 'Compact the context',
      also: 'summarize',
      when: () => !!active() && !running(),
      run: () => void call(api.compact(active()!), 'Not compacted'),
    },
    { id: 'project.open', group: 'Project', label: 'Open a folder…', keys: 'Ctrl+O', run: () => pickFolder() },
    { id: 'project.remote', group: 'Project', label: 'Open over SSH…', also: 'remote host', keys: 'Ctrl+Shift+O', run: () => openRemote() },
    {
      id: 'project.copy-path', why: needsProject,
      group: 'Project',
      label: "Copy the project's path",
      when: () => !!shownProject(),
      run: () => {
        const project = shownProject()!
        void api.copy(project.host === 'local' ? project.path : `${project.host}:${project.path}`)
      },
    },
    {
      id: 'project.reveal', why: 'Only for a project on this machine',
      group: 'Project',
      label: 'Show in the file manager',
      when: () => shownProject()?.host === 'local',
      run: () => void api.reveal(shownProject()!.path).catch(() => {}),
    },
    { id: 'project.hide', why: needsProject, group: 'Project', label: 'Hide the project', when: () => !!shownProject(), run: () => void hideProject(shownProject()!) },
    { id: 'panel.toggle', why: needsProject, group: 'View', label: 'Show or hide the panel', keys: 'Ctrl+B', when: inProject, run: () => togglePanel() },
    { id: 'sidebar.toggle', group: 'View', label: 'Show or hide the sidebar', keys: 'Ctrl+H', run: () => sidebarHidden.set(!sidebarHidden()) },
    ...PANELS.map(
      (one): Command => ({ id: `panel.${one.kind}`, group: 'Panel', label: one.title, when: inProject, why: needsProject, run: () => openPanel(one.kind) }),
    ),
    { id: 'tab.close', why: 'No tab open', group: 'Tab', label: 'Close the tab', keys: 'Ctrl+W', when: () => !!focusedTab() && !settingsOpen(), run: () => closeFocused() },
    { id: 'tab.next', why: 'No other tab here', group: 'Tab', label: 'Next tab', keys: 'Ctrl+Tab', when: () => (focusedGroup()?.group.tabs.length ?? 0) > 1, run: () => nextTab() },
    { id: 'tab.previous', why: 'No other tab here', group: 'Tab', label: 'Previous tab', keys: 'Ctrl+Shift+Tab', when: () => (focusedGroup()?.group.tabs.length ?? 0) > 1, run: () => nextTab(true) },
    { id: 'tab.split', why: 'No other tab here', group: 'Tab', label: 'Move the tab to the right', also: 'split', keys: 'Ctrl+\\', when: () => (focusedGroup()?.group.tabs.length ?? 0) > 1, run: () => splitRight() },
    {
      id: 'tab.keep', why: 'The tab shown is not a preview',
      group: 'Tab',
      label: 'Keep the preview open',
      when: () => {
        const now = layout()
        const tab = focusedTab()
        return !!now && !!tab && now.groups[now.focused]?.preview === tabKey(tab)
      },
      run: () => keepTabKey(tabKey(focusedTab()!)),
    },
    { id: 'file.save', why: 'No file shown', group: 'File', label: 'Save', keys: 'Ctrl+S', when: () => focusedTab()?.kind === 'file' && !settingsOpen(), run: () => saveFocused() },
    {
      id: 'git.uncommitted', why: needsProject,
      group: 'Git',
      label: 'Uncommitted changes',
      also: 'diff',
      when: inProject,
      run: () => openView({ kind: 'commit', hash: WORKTREE }),
    },
    { id: 'git.history', why: needsProject, group: 'Git', label: 'History', also: 'log commits', when: inProject, run: () => openPanel('history') },
    { id: 'terminal.new', why: needsProject, group: 'Terminal', label: 'New terminal', keys: 'Ctrl+`', when: inProject, run: () => void openTerminal() },
    { id: 'terminal.sandbox', why: needsProject, group: 'Terminal', label: 'New terminal in a sandbox…', keys: 'Ctrl+Shift+`', when: inProject, run: () => askTerminal() },
    ...(['start', 'stop', 'restart'] as const).map(
      (action): Command => ({
        id: `sandbox.${action}`,
        why: () => (inProject() ? 'The project runs in no sandbox' : needsProject()),
        group: 'Sandbox',
        label: `${action[0]!.toUpperCase()}${action.slice(1)} the project's sandbox`,
        also: action === 'start' ? 'run container' : 'container',
        when: () => inProject() && !!defaultSandbox(shownProject()!),
        run: () => void sandboxByCommand(action),
      }),
    ),
    { id: 'sandbox.new', why: needsProject, group: 'Sandbox', label: 'New sandbox', when: inProject, run: () => createSandbox() },
    { id: 'sandbox.agent', why: needsProject, group: 'Sandbox', label: 'New sandbox, described to the agent', also: 'setup', when: inProject, run: () => createSandbox(true) },
    { id: 'settings.open', group: 'Settings', label: 'Open the settings', keys: 'Ctrl+,', run: () => openSettings() },
    ...SETTINGS_PAGES.map((page): Command => ({ id: `settings.${page.id}`, group: 'Settings', label: page.label, run: () => openSettings(page.id) })),
    { id: 'servers.check', group: 'Servers', label: 'Check the servers again', run: () => checkModels(true) },
    { id: 'help.tour', group: 'Help', label: 'Take the tour', also: 'tutorial guide onboarding start', run: () => startTour() },
  ]

  /**
   * The tour (Help › Take the tour, the home's "Take the tour"): each step
   * points at the real thing and ends when it is done; done ones are passed.
   */
  const TOUR: TourStep[] = [
    {
      id: 'server',
      title: 'Connect a model server',
      text: 'DeepSeek, OpenRouter, llama.cpp or any OpenAI-compatible server. Add one and save.',
      targets: ['[data-tour="server"]'],
      done: () => !!modelStatus()?.servers.some((server) => server.reachable),
      go: { label: 'Open Servers', run: () => openSettings('servers') },
    },
    {
      id: 'project',
      title: 'Open a project',
      text: 'The folder the agent works in, here or over SSH.',
      targets: ['[aria-label="Open project"]'],
      // One on screen now, not merely in the list.
      done: () => inProject(),
      go: { label: 'Open a folder', run: () => pickFolder() },
    },
    ...(
      [
        ['sessions', 'Sessions', 'Your chats with the agent in this project. Each opens as a tab.'],
        ['files', 'Files', 'Click a file to view it, double-click to keep it open, drag it into a message to mention it.'],
        ['roles', 'Roles', 'How the agent works: careful asks first, agent just acts. Pick one per chat, under the message box.'],
        ['sandboxes', 'Sandboxes', "Confines the agent's tools. Choose the sandbox the project runs in (its chats, terminals and git), start or stop it, or have the agent make one."],
      ] as const
    ).map(
      ([kind, title, text]): TourStep => ({
        id: kind,
        title,
        text,
        look: true,
        targets: [`aside[aria-label="${title}"]`, `nav[aria-label="Panels"] [aria-label="${title}"]`],
        also: [`nav[aria-label="Panels"] [aria-label="${title}"]`],
        enter: () => shownProject() && settingsOpen() === false && openPanel(kind),
        done: () => false,
      }),
    ),
  ]
  /** The tour's step, while it runs (`end`: its last card); kept, so it goes on after a restart. */
  const tourStep = persisted<string | null>('tour', null, (text) => text || undefined, { write: (step) => step ?? '' })
  /** The tour to step `id` (none: its last card). */
  const tourTo = (id: string | undefined) => tourStep.set(id ?? 'end')
  const startTour = () => tourTo(TOUR[0]!.id)

  /** How a tab shows (tab-look.tsx), from what the app knows of it. */
  /** A bash call's tab: its command, and whether it runs. */
  const outputFacts = (session: string, call: string) => {
    const tool = sessions[session] ? findTool(viewOf(session).transcript, call) : undefined
    return tool && { command: callSummary('bash', tool.args), running: tool.background ? !tool.background.ended : tool.state !== 'done' }
  }
  const tabLook = (tab: Tab): TabLook => {
    const session = tab.kind === 'chat' ? sessions[tab.id] : undefined
    const project = shown()
    return tabLookOf(tab, {
      session,
      awayTitle: tab.kind === 'chat' ? outOfReach[tab.id]?.title : undefined,
      roleColor: session && roleColor(session),
      where: shownProject()?.path,
      dirty: tab.kind === 'file' && !!project && isDirty(editorKey(project, tab.path)),
      ...(tab.kind === 'output' && outputFacts(tab.session, tab.call)),
    })
  }
  /** What each chat pane takes from the app. */
  const chatApp: ChatApp = {
    sessions,
    outOfReach,
    viewOf,
    answerings,
    setAnswerings,
    paneOf,
    editing,
    startEdit,
    endEdit,
    drafts,
    setDrafts,
    draftImages,
    setDraftImages,
    failures,
    setFailures,
    lists,
    loadLists,
    roleColor,
    configure,
    setup,
    openSandboxNamed,
    createSandbox,
    showSandboxes: () => openPanel('sandboxes'),
    useSandbox,
    openSettings,
    openFile,
    openOutput,
    expandEdits: () => prefs().expandEdits,
    previewImages: () => prefs().previewImages,
    isFile,
  }
  /** A tab's body; one that throws (a host gone under a reading) shows why, the rest of the window goes on. */
  /**
   * A tab's view, made once for the tab in its project: what it shows is
   * read by its parts as it changes (the file picked in a commit), the
   * view is not made again (which read everything again, blank meanwhile).
   */
  const tabContent = (tab: Tab): JSX.Element => (
    <Guarded what={untrack(() => tabLook(tab).label)}>
      <Show when={shownProject()} keyed>
        {(project) => project && untrack(() => tabBody(tab))}
      </Show>
    </Guarded>
  )
  const tabBody = (tab: Tab): JSX.Element => {
    if (tab.kind === 'chat') return <ChatPane id={tab.id} app={chatApp} />
    if (tab.kind === 'output')
      return (
        <OutputView
          tool={findTool(viewOf(tab.session).transcript, tab.call)}
          fontFamily={prefs().fontMono ? `"${prefs().fontMono}", 'Ubuntu Mono', monospace` : "'Ubuntu Mono', monospace"}
          fontSize={prefs().textSizes.terminal}
          lineHeight={prefs().codeLineHeight / 100}
          accent={accentColor(prefs())}
          bold={prefs().terminalBold}
          colors={terminalColors(prefs())}
        />
      )
    if (tab.kind === 'terminal')
      return (
        <div class="flex min-h-0 flex-1 flex-col">
          {/* Its sandbox stopped (by hand): the tab stays, to open it again there. */}
          <Show when={terminals.stoppedWithSandbox(tab.id) && shownProject()}>
            {(project) => (
              <div role="status" class="flex shrink-0 items-center gap-2 border-b border-line px-4 py-1.5 text-small text-muted">
                <span class="flex-1">Sandbox {tab.sandbox} stopped</span>
                <button type="button" class="button h-7" onClick={() => void terminals.reopen(project(), tab.id)}>
                  Reopen
                </button>
              </div>
            )}
          </Show>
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
        </div>
      )
    if (tab.kind === 'config')
      return (
        <div class="min-h-0 flex-1 overflow-y-auto">
          <div class="mx-auto flex max-w-[680px] flex-col gap-6 px-8 pt-8 pb-24">
            <MokaRolesPage prefs={prefs()} onSaved={mokaSaved} focus={configFocus().roles} />
          </div>
        </div>
      )
    if (tab.kind === 'sandbox')
      return (
        <Show when={shownProject()}>
          {(project) => (
            <SandboxTab
              id={tab.id}
              project={project()}
              hosts={['local', ...Object.keys(hosts()).sort()]}
              sessions={ordered()}
              control={sandboxes}
              onOpenPort={project().host === 'local' ? (address) => void call(api.openPort(address), 'Could not open it') : undefined}
              canAgent={(host) => !!setupFrom(host)}
              onAsk={(host, sandbox, text) => {
                const from = setupFrom(host)
                if (from) void setup(from, sandbox, text, true)
              }}
              onSaved={mokaSaved}
              onMoved={moveSandboxTab}
              onGone={(id) => void closeTabKey(`sandbox:${id}`)}
              onOpen={openSandbox}
              onBuild={(sandbox, host) => void buildSandbox(tab.id, sandbox, host)}
              onShowBuild={showBuild}
              askFirst={askFirst.has(tab.id)}
            />
          )}
        </Show>
      )
    const key = tabKey(tab)
    const project = shownProject()
    if (!project) return undefined
    const again = () => refresh() + (tabState[key]?.again ?? 0)
    if (tab.kind === 'commit' || tab.kind === 'compare')
      return (
        <ComparisonView
          project={project}
          tab={tab}
          refresh={again()}
          onPick={(path) => updateLayout(shown()!, (now) => keepTab(replaceTab(now, key, { ...tab, path }), key))}
          onSwap={() => tab.kind === 'compare' && updateLayout(shown()!, (now) => replaceTab(now, key, { kind: 'compare', base: tab.compared, compared: tab.base }))}
        />
      )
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
  const tabActions = (tab: Tab): JSX.Element => (
    <TabActions
      tab={tab}
      source={!!tabState[tabKey(tab)]?.source}
      onSource={() => setTabState(tabKey(tab), (now) => ({ again: now?.again ?? 0, source: !now?.source }))}
      onAgain={() => setTabState(tabKey(tab), (now) => ({ ...now, again: (now?.again ?? 0) + 1 }))}
      onOpenFile={(path) => openView({ kind: 'file', path })}
    />
  )
  /** Drags the edge between groups `left` and `left + 1`. */
  const resizeGroupsAt = (event: PointerEvent, left: number) => {
    const right = (event.currentTarget as HTMLElement).parentElement!
    const both = right.getBoundingClientRect().width + (right.previousElementSibling?.getBoundingClientRect().width ?? 0)
    const start = event.clientX
    const before = layout()
    const project = shown()
    if (!before || !project) return
    dragFrom(event, (moved) => updateLayout(project, () => resizeGroups(before, left, (moved.clientX - start) / both)))
  }

  return (
    <div class={`flex h-full flex-col ${away() ? 'away' : ''}`}>
      {/* moka reaches no model (or some server fails): across the whole window, over everything. */}
      <ServerBanner
        status={modelStatus()}
        checking={checking()}
        onRetry={() => checkModels(true)}
        onServers={() => openSettings('servers')}
      />
      {/* The sidebar on the right (the setting): everything in the reverse order, the project panel on the left. */}
      <div class={`flex min-h-0 flex-1 overflow-hidden ${prefs().sidebarSide === 'right' ? 'flex-row-reverse' : ''}`}>
      {/* The settings cover the whole window: the sidebar is hidden (kept, with its state). */}
      <div class={settingsOpen() || !sidebarShown() ? 'hidden' : 'contents'}>
        <Sidebar
          sandboxRunning={sandboxActive}
          side={prefs().sidebarSide}
          width={width()}
          onResize={resize}
          onResetWidth={width.reset}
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
            if (kind === 'changes') {
              openPanel('history')
              openView({ kind: 'commit', hash: WORKTREE })
            } else openPanel(kind)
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
                  onMokaSaved={mokaSaved}
                  status={modelStatus()}
                  checking={checking()}
                  onCheck={() => checkModels(true)}
                  onClose={closeSettings}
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
                  onSettings={(page) => openSettings(page)}
                  hosts={hosts()}
                  status={modelStatus()}
                  checking={checking()}
                  onRetry={() => checkModels(true)}
                  onTour={() => startTour()}
                  onCommands={() => setPalette('commands')}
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
                    onKeep={keepTabKey}
                    picked={picked()}
                    onPick={(key, range) => {
                      const tabs = group().tabs.map(tabKey)
                      pickTab(tabs, key, group().active ?? tabs[0], range)
                    }}
                    onDrop={(key, side, at) => dropTab(key, index, side, at)}
                    rename={(tab) => {
                      const session = tab.kind === 'chat' ? sessions[tab.id] : undefined
                      return session && { value: session.title, set: (title) => void call(api.rename(session.id, title), 'Not renamed') }
                    }}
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
          sandboxed={(() => {
            const project = shownProject()
            const name = project && defaultSandbox(project)
            return name === undefined ? undefined : !!name
          })()}
          sandboxRunning={shownProject() ? sandboxActive(shownProject()!) : undefined}
          scale={prefs().textSizes.panel / 16}
          onSettings={openSettings}
          onTerminal={() => void openTerminal()}
          onTerminalMenu={(x, y) => setTerminalMenu({ x, y })}
          terminalRef={(button) => (terminalButton = button)}
          content={(kind) =>
            kind === 'sessions' ? (
              <Show when={shownProject()}>
                {(project) => (
                  <SessionsPanel
                    sessions={ordered().filter((session) => projectKey(session.project) === projectKey(project()))}
                    name={folderName(project().path)}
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
                      onOpen={(path, keep) => openView({ kind: 'file', path }, keep)}
                      refresh={refresh()}
                      onChanged={filesChanged}
                    />
                  </Guarded>
                )}
              </Show>
            ) : kind === 'history' ? (
              <Show when={shownProject()} keyed>
                {(project) => (
                  <Guarded what="The history">
                    <HistoryPanel
                      project={project}
                      refresh={refresh()}
                      marks={historyMarks()}
                      onOpen={(hash, keep) => openView({ kind: 'commit', hash }, keep)}
                      onCompare={(base, compared) => openView({ kind: 'compare', base, compared })}
                      note={gitNote(project)}
                    />
                  </Guarded>
                )}
              </Show>
            ) : (
              <Show when={shownProject()} keyed>
                {(project) => (
                  <Guarded what={kind === 'roles' ? 'The roles' : 'The sandboxes'}>
                    <RolePanel
                      part={kind === 'roles' ? 'roles' : 'sandboxes'}
                      project={project}
                      onOpenRole={(focus) => openConfig('roles', focus)}
                      onOpenSandbox={openSandboxAt}
                      onCopy={(part, entry) => {
                        void call(copyToProject(part, entry, project, mokaSaved), 'Could not copy it').then((focus) => {
                          if (!focus) return
                          if (part === 'roles') openConfig('roles', focus)
                          else openSandboxAt(focus)
                        })
                      }}
                      onTerminal={(name) => void openTerminal(name)}
                      control={sandboxes}
                      onOpenPort={project.host === 'local' ? (address) => void call(api.openPort(address), 'Could not open it') : undefined}
                    />
                  </Guarded>
                )}
              </Show>
            )
          }
          actions={(kind) =>
            kind === 'roles' ? (
              <PanelButton label="New role" onClick={() => openConfig('roles')}>
                <Plus size={14} />
              </PanelButton>
            ) : kind === 'sandboxes' ? (
              <PanelButton label="New sandbox" onClick={(event) => setNewSandboxMenu({ x: event.clientX, y: event.clientY })}>
                <Plus size={14} />
              </PanelButton>
            ) : undefined
          }
          projectName={shownProject() && folderName(shownProject()!.path)}
          open={panel()}
          onOpen={openPanel}
          width={panelWidth()}
          onResize={resizePanel}
          onResetWidth={panelWidth.reset}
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
      <Show when={tourStep()}>
        {(at) => <Guarded what="The tour"><Tour steps={TOUR} at={at()} onStep={tourTo} onClose={() => tourStep.set(null)} /></Guarded>}
      </Show>
      <Show when={palette()} keyed>
        {(start) => (
          <Guarded what="The palette">
            <Palette
              start={start}
              where={inProject() ? shownProject() : undefined}
              commands={COMMANDS}
              onOpen={(path) => openView({ kind: 'file', path })}
              onClose={() => setPalette(undefined)}
            />
          </Guarded>
        )}
      </Show>
      <Lightbox />
      <Notices />
      <Show when={askingSave()}>{(ask) => <AskSave names={ask().names} onAnswer={(answer) => ask().answer(answer)} />}</Show>
      <Show when={newSandboxMenu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'Empty', act: 'empty' },
              { label: 'Described to the agent…', act: 'agent' },
            ]}
            onAct={(act) => {
              setNewSandboxMenu(undefined)
              createSandbox(act === 'agent')
            }}
            onClose={() => setNewSandboxMenu(undefined)}
          />
        )}
      </Show>
      <Show when={terminalMenu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'No sandbox', act: '', hint: shownProject() && terminalSandbox(shownProject()!) ? undefined : 'Ctrl+`' },
              ...(projectSandboxes().length ? (['line'] as const) : []),
              ...projectSandboxes().map((sandbox) => ({
                label: `In ${sandbox.name}`,
                act: sandbox.name,
                hint: shownProject() && terminalSandbox(shownProject()!) === sandbox.name ? 'Ctrl+`' : undefined,
              })),
            ]}
            onAct={(name) => {
              setTerminalMenu(undefined)
              void openTerminal(name || null)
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

