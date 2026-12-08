import { Pencil, RefreshCw } from 'lucide-solid'
import { createEffect, createMemo, createSignal, on, onCleanup, onMount, Show } from 'solid-js'
import { createStore, produce, reconcile } from 'solid-js/store'
import { accentColor, DEFAULT_PREFS, projectKey, SIDEBAR_SIZES, type HostState, type Answers, type ModelChoice, type NamedChoice, type Numbered, type PastedImage, type Prefs, type Project, type SessionInfo } from '../../core/events'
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
import { FilesPanel } from './components/FilesPanel'
import { ChangesPanel } from './components/ChangesPanel'
import { Views } from './components/Views'
import { QuickOpen } from './components/QuickOpen'
import { projectRelative, sessionEdits, viewId, type SessionViews, type View as Opened } from './views'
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
  const [active, setActive] = createSignal<string>()
  /** The settings page is open (in place of home or a session). */
  const [settingsOpen, setSettingsOpen] = createSignal(false)
  /** The agent's questions are open: the input is the current one's own answer (the draft is set aside). */
  const [answering, setAnswering] = createSignal<AnswerBinding | null>(null)
  // The questions are done: the input is the message again, and has the focus (its box may be new).
  createEffect(on(answering, (now, before) => before && !now && queueMicrotask(() => input?.focus()), { defer: true }))
  const [prefs, setPrefs] = createSignal<Prefs>(DEFAULT_PREFS)
  const home = () => (setSettingsOpen(false), setActive(undefined))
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
    if (beforeSettings && sessions[beforeSettings]) select(beforeSettings)
  }
  const [drafts, setDrafts] = createStore<Record<string, string>>({})
  /** Each draft's pasted images, kept until sent (an undo may bring a marker back). */
  const [draftImages, setDraftImages] = createStore<Record<string, PastedImage[]>>({})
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
    stick = true
    queueMicrotask(() => {
      if (scroller) scroller.scrollTop = scroller.scrollHeight
      input?.focus()
      input?.setSelectionRange(input.value.length, input.value.length)
    })
  }
  /** Ends an edit (cancelled or sent): the draft set aside comes back. */
  const endEdit = (session: string) => {
    const was = editing[session]
    if (!was) return
    setEditing(session, undefined!)
    setDrafts(session, was.draft)
    setDraftImages(session, was.images)
    queueMicrotask(() => input?.focus())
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
      void api.since(id, 0).then((past) => {
        past.forEach(created.apply)
        created.held?.forEach(created.apply)
        created.held = undefined
      })
      view = created
    }
    return view
  }
  const view = createMemo(() => (active() ? viewOf(active()!) : undefined))
  const pending = () => (view() ? waiting(view()!.transcript) : undefined)

  let scroller: HTMLDivElement | undefined
  let input!: HTMLTextAreaElement
  let stick = true

  /** Asks moka for the project's lists; again each time a picker opens (servers come and go). */
  const loadLists = (id: string) => {
    const project = sessions[id]?.project
    if (!project) return
    const path = projectKey(project)
    void api.choices(id, 'models').then(({ items, error }) => setLists(path, { models: items as ModelChoice[], error }))
    void api.choices(id, 'roles').then(({ items }) => setLists(path, { roles: items as NamedChoice[] }))
    void api.choices(id, 'sandboxes').then(({ items }) => setLists(path, { sandboxes: items as NamedChoice[] }))
  }
  /** The session's role's own color, if it has one (its outline, its name in the picker). */
  const roleColor = (session: SessionInfo) => {
    const roles = lists[projectKey(session.project)]?.roles
    const name = session.settings.role ?? roles?.find((item) => item.default)?.name
    return roles?.find((item) => item.name === name)?.color
  }
  const configure = (id: string, change: Change) => {
    // A refused change (a turn started meanwhile) changes nothing; a failed restart is in the events.
    void api.configure(id, change).catch(() => {})
  }

  const select = (id: string) => {
    const project = sessions[id]?.project
    if (!project || !lists[projectKey(project)]) loadLists(id)
    setSettingsOpen(false)
    setActive(id)
    stick = true
    queueMicrotask(() => input?.focus())
  }

  onMount(async () => {
    const offEvent = api.onEvent((id, numbered) => {
      const known = views.get(id)
      if (!known) return
      if (known.held) known.held.push(numbered)
      else known.apply(numbered)
    })
    const offSession = api.onSession((info) => setSessions(info.id, reconcile(info)))
    // eslint-disable-next-line solid/reactivity -- an IPC event handler, run on each event
    const offRemoved = api.onRemoved((id) => {
      views.delete(id)
      setDrafts(id, undefined!)
      setDraftImages(id, undefined!)
      setEditing(id, undefined!)
      setSessions(id, undefined!)
      // The deleted session was on screen: back home.
      if (active() === id) setActive(undefined)
    })
    const offHosts = api.onHosts(setHosts)
    void api.hosts().then(setHosts)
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
    const offChime = api.onChime(chime)
    const offPrefs = api.onPrefs(setPrefs)
    void api.prefs().then(setPrefs)
    onCleanup(() => {
      offChime()
      offPrefs()
      offShow()
      offEvent()
      offSession()
      offRemoved()
      offProjects()
      offHosts()
    })
    const [list, all] = await Promise.all([api.projects(), api.sessions()])
    setProjects(list)
    setSessions(Object.fromEntries(all.map((info) => [info.id, info])))
    // No session opens by itself: the window starts on the home page.
  })

  const create = async (project: Project) => {
    // A remote host may not answer: its state in the sidebar says why.
    const info = await api.create(project).catch(() => undefined)
    if (!info) return
    setSessions(info.id, info)
    select(info.id)
  }
  /**
   * A sandbox setup session from session `from` (to change `sandbox`, else a
   * new one): opened, its input ready (`text`, else a start for a change).
   */
  const setup = async (from: string, sandbox?: string, text?: string) => {
    let info: SessionInfo
    try {
      info = await api.setup(from, sandbox)
    } catch (error) {
      // A remote host that does not answer, most likely: say so, never nothing.
      alert(`Could not start the sandbox setup: ${String((error as Error).message).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
      return
    }
    setSessions(info.id, info)
    const draft = text ?? (sandbox ? `Change the sandbox ${sandbox}: ` : undefined)
    if (draft) setDrafts(info.id, draft)
    select(info.id)
    queueMicrotask(() => input?.setSelectionRange(input.value.length, input.value.length))
  }
  /**
   * The session a setup session on `host` starts from (its project, model):
   * the one the settings were opened from if it is there, else the latest
   * there. None: no session on that machine yet.
   */
  const setupFrom = (host: string): string | undefined => {
    const shown = (session?: SessionInfo) =>
      !!session && !session.setup && session.project.host === host && projects().some((one) => projectKey(one) === projectKey(session.project))
    const before = beforeSettings ? sessions[beforeSettings] : undefined
    return shown(before) ? before!.id : ordered().find((session) => shown(session))?.id
  }
  /** "Use it": the sandbox goes to the session the setup came from, which is shown. */
  const useSandbox = async (id: string, name: string) => {
    const origin = await api.useSandbox(id, name).catch(() => undefined)
    if (origin && sessions[origin]) select(origin)
  }
  const openProject = async () => {
    const project = await api.openProject()
    if (project) await create(project)
  }
  /** Hides a project (nothing deleted); asks first only when one of its sessions has a turn running (it stops). */
  const hideProject = async (project: Project) => {
    const name = project.path.split('/').filter(Boolean).at(-1)
    const running = Object.values(sessions).some(
      (session) => projectKey(session.project) === projectKey(project) && sessionState(session) === 'running',
    )
    if (running && !confirm(`Hide ${name}? Its running turns stop; its sessions stay.`)) return
    await api.removeProject(project)
    const shown = current()?.project
    if (shown && projectKey(shown) === projectKey(project)) setActive(undefined)
  }
  /** Deletes a project's sessions for good (confirmed in the sidebar) and hides it. */
  const deleteProject = async (project: Project) => {
    const shown = current()?.project
    if (shown && projectKey(shown) === projectKey(project)) setActive(undefined)
    await api.deleteProject(project).catch((error: Error) => alert(`Could not delete: ${error.message}`))
  }
  const stop = () => {
    const id = active()
    if (id && running()) void api.stop(id)
  }

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      if (settingsOpen()) closeSettings()
      else if (active() && editing[active()!] && !running()) endEdit(active()!)
      else stop()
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
      if (current()) openPanel(panel() ? null : (localStorage.getItem('panel-last') as PanelKind | null) ?? 'files')
    }
    // Ctrl+E: open a file of the project (with a session on screen).
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'e') {
      event.preventDefault()
      if (current() && !settingsOpen()) setQuickOpen((open) => !open)
    }
    // Ctrl+H: the sidebar.
    if (event.ctrlKey && !event.shiftKey && event.key.toLowerCase() === 'h') {
      event.preventDefault()
      setSidebarShown((shown) => !shown)
      localStorage.setItem('sidebar-hidden', sidebarShown() ? '' : '1')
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
    const move = (moved: PointerEvent) => setWidth(Math.round(Math.min(480, Math.max(180, moved.clientX))))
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
      setPanelWidth(Math.round(Math.min(480, Math.max(180, window.innerWidth - STRIP_WIDTH - moved.clientX))))
    const done = () => {
      handle.removeEventListener('pointermove', move)
      localStorage.setItem('panel-width', String(panelWidth()))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', done, { once: true })
  }

  // Views: what the user opened beside the chat, per session, kept between runs.
  const VIEWS_WIDTH = 640
  const CHAT_MIN = 400
  const [opened, setOpened] = createStore<Record<string, SessionViews>>(
    (() => {
      try {
        return JSON.parse(localStorage.getItem('views') ?? '{}') as Record<string, SessionViews>
      } catch {
        return {}
      }
    })(),
  )
  createEffect(() => localStorage.setItem('views', JSON.stringify(opened)))
  const shownViews = () => (active() && opened[active()!]?.open.length ? opened[active()!] : undefined)
  const openView = (view: Opened) => {
    const id = active()
    if (!id) return
    const key = viewId(view)
    setOpened(id, (now) => ({
      open: now?.open.some((one) => viewId(one) === key) ? now.open : [...(now?.open ?? []), view],
      active: key,
    }))
  }
  const closeView = (key: string) => {
    const id = active()
    const now = id ? opened[id] : undefined
    if (!id || !now) return
    const at = now.open.findIndex((one) => viewId(one) === key)
    const open = now.open.filter((one) => viewId(one) !== key)
    const next = now.active === key ? open[Math.min(at, open.length - 1)] : open.find((one) => viewId(one) === now.active)
    setOpened(id, reconcile({ open, active: next ? viewId(next) : undefined }))
  }
  const activeView = () => {
    const shown = shownViews()
    return shown?.open.find((one) => viewId(one) === shown.active)
  }
  const activeFile = () => (activeView()?.kind === 'file' ? activeView()!.path : undefined)
  // The files this session's tools changed, from its transcript.
  const edits = createMemo(() => {
    const session = current()
    return session ? sessionEdits(view()?.transcript.items ?? [], session.project.path) : new Map()
  })
  /** A tool call's line in the chat, brought into sight (its edit opened by the user from the Changes panel). */
  const jump = (call: string) => {
    const line = document.getElementById(`call-${call}`)
    line?.scrollIntoView({ block: 'center' })
    line?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })
  }
  // A turn of the session on screen ended: what it changed is read again.
  const [refresh, setRefresh] = createSignal(0)
  createEffect(on(running, (now, before) => before && !now && setRefresh((count) => count + 1), { defer: true }))

  /** A path as the agent wrote it (relative or absolute), opened as a view when it is in the project. */
  const openFile = (path: string) => {
    const session = current()
    const relative = session && projectRelative(path, session.project.path)
    if (relative) openView({ kind: 'file', path: relative })
  }
  // The project's files (moka's `@` list), asked once per session and turn: is a path one of them?
  const known = new Map<string, Promise<Set<string>>>()
  createEffect(on(refresh, () => known.clear(), { defer: true }))
  const isFile = async (path: string) => {
    const session = current()
    const relative = session && projectRelative(path, session.project.path)
    if (!session || !relative) return false
    let files = known.get(session.id)
    if (!files) {
      files = api.files(session.id).then((list) => new Set(list), () => new Set<string>())
      known.set(session.id, files)
    }
    return (await files).has(relative)
  }
  const [quickOpen, setQuickOpen] = createSignal(false)

  const [viewsWidth, setViewsWidth] = createSignal(Number(localStorage.getItem('views-width')) || VIEWS_WIDTH)
  const resizeViews = (event: PointerEvent) => {
    event.preventDefault()
    const handle = event.currentTarget as HTMLElement
    handle.setPointerCapture(event.pointerId)
    const move = (moved: PointerEvent) => {
      const right = STRIP_WIDTH + (panel() ? panelWidth() : 0)
      const most = window.innerWidth - right - (sidebarShown() ? width() : 0) - CHAT_MIN
      setViewsWidth(Math.round(Math.max(240, Math.min(most, window.innerWidth - right - moved.clientX))))
    }
    const done = () => {
      handle.removeEventListener('pointermove', move)
      localStorage.setItem('views-width', String(viewsWidth()))
    }
    handle.addEventListener('pointermove', move)
    handle.addEventListener('pointerup', done, { once: true })
  }

  return (
    <div class={`flex h-full overflow-hidden ${away() ? 'away' : ''}`}>
      {/* The settings cover the whole window: the sidebar is hidden (kept, with its state). */}
      <div class={settingsOpen() || !sidebarShown() ? 'hidden' : 'contents'}>
        <Sidebar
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
          onRename={(id, title) => void api.rename(id, title)}
          onDelete={(id) => void api.remove(id)}
          onHome={home}
          onSettings={openSettings}
          page={settingsOpen() ? 'settings' : active() ? 'session' : 'home'}
          few={prefs().sidebarSessions}
          scale={SIDEBAR_SIZES[prefs().sidebarSize]}
          drafted={(id) => !!drafts[id]?.trim()}
        />
      </div>
      <main class={`flex flex-1 flex-col ${shownViews() && current() && !settingsOpen() ? 'min-w-[400px]' : 'min-w-0'}`}>
        <Show
          when={current()}
          keyed
          fallback={
            <Show
              when={!settingsOpen()}
              fallback={
                <SettingsPage
                  prefs={prefs()}
                  onChange={(change) => void api.setPrefs(change)}
                  onMokaSaved={() => {
                    // moka's lists changed: dropped, and the open session's asked again now.
                    setLists(reconcile({}))
                    if (active()) loadLists(active()!)
                  }}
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
              <Home
                recent={prefs().recentSessions}
                projects={projects()}
                sessions={ordered()}
                drafted={(id) => !!drafts[id]?.trim()}
                onSelect={select}
                onCreate={(project) => void create(project)}
                onOpenProject={() => void openProject()}
                onOpenRemote={() => setRemoteOpen(true)}
                hosts={hosts()}
              />
            </Show>
          }
        >
          {(session) => (
            <>
              {/* The transcript fades into the black above the composer as it scrolls. */}
              <div class="relative flex min-h-0 flex-1 flex-col">
                <div
                  ref={(element) => {
                    scroller = element
                    const observer = new ResizeObserver(() => {
                      if (stick) element.scrollTop = element.scrollHeight
                    })
                    queueMicrotask(() => element.firstElementChild && observer.observe(element.firstElementChild))
                    onCleanup(() => observer.disconnect())
                  }}
                  class="flex-1 overflow-y-auto"
                  onScroll={() => {
                    if (scroller) stick = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 40
                  }}
                >
                  <div>
                    <Show
                      when={view()?.transcript.items.length}
                      fallback={
                        <div class="pt-[30vh] text-center text-muted">
                          <div class="text-text">{session.setup ? 'Sandbox setup' : session.title || 'New session'}</div>
                          <div class="font-mono text-small">{projectKey(session.project)}</div>
                          <Show when={session.setup}>
                            <div class="mx-auto mt-3 max-w-md text-label">
                              Describe the sandbox you need: the agent asks what it must, writes the files and builds the
                              image, asking before each command. Then use it in “
                              {(session.setup?.origin && sessions[session.setup.origin]?.title) || 'New session'}” in one click.
                            </div>
                          </Show>
                        </div>
                      }
                    >
                      <ActionsProvider
                        value={{
                          busy: running,
                          edit: (message) => startEdit(session.id, message),
                          redo: (call) => void api.redo(session.id, call),
                          openFile,
                          isFile,
                        }}
                      >
                        <Transcript transcript={view()!.transcript} running={running()} cut={editing[session.id]?.id} />
                      </ActionsProvider>
                    </Show>
                    {/* A setup session: the sandboxes its turns made, to use or to fix. */}
                    <Show when={!running() && !editing[session.id] && session.setup?.changes.length}>
                      <SetupCard
                        changes={session.setup!.changes}
                        origin={session.setup!.origin ? sessions[session.setup!.origin] : undefined}
                        onUse={(name) => void useSandbox(session.id, name)}
                        onSend={(text) => {
                          setDrafts(session.id, text)
                          queueMicrotask(() => input?.focus())
                        }}
                      />
                    </Show>
                  </div>
                </div>
                <div class="pointer-events-none absolute right-3 bottom-0 left-0 h-10 bg-linear-to-t from-bg to-transparent" />
              </div>
              {/* Sent while the turn runs, not read yet: apart, with a way to send at once. */}
              <Show when={view()?.transcript.queued.length}>
                <QueuedMessages
                  queued={view()!.transcript.queued}
                  waiting={!!pending()}
                  onSendNow={() => void api.stop(session.id)}
                />
              </Show>
              <Show when={pending()}>
                {(now) => (
                  <Pending
                    waiting={now()}
                    draft={!!drafts[session.id]?.trim()}
                    onApprove={(call) => void api.approve(session.id, call)}
                    onDeny={(call, reason) => void api.deny(session.id, call, reason)}
                    onAnswer={(answers) => void api.answer(session.id, answers && cleanAnswers(answers))}
                    onDone={() => input.focus()}
                    focusInput={() => input.focus()}
                    onAnswering={setAnswering}
                  />
                )}
              </Show>
              {/* moka's config was saved: this session's moka still has the old one. Restarting is up to the user. */}
              <Show when={session.stale}>
                <div class="px-4 pb-2">
                  <div
                    role="status"
                    class="mx-auto flex max-w-[860px] items-center gap-2.5 rounded-box border border-line px-3 py-1.5 text-small text-muted"
                  >
                    <RefreshCw size={13} class="shrink-0" />
                    <span class="flex-1">moka's config changed: restart this session to apply it. The conversation goes on.</span>
                    <button
                      type="button"
                      class="button h-7"
                      disabled={running()}
                      title={running() ? 'After this turn' : "Restart this session's moka"}
                      onClick={() => void api.restart(session.id).catch(() => {})}
                    >
                      Restart
                    </button>
                  </div>
                </div>
              </Show>
              {/* A message being edited: what sending drops, and the way back. */}
              <Show when={editing[session.id]}>
                {(edit) => (
                  <div class="px-4 pb-2">
                    <div
                      role="status"
                      class="mx-auto flex max-w-[860px] items-center gap-2.5 rounded-box border border-line px-3 py-1.5 text-small text-muted"
                    >
                      <Pencil size={13} class="shrink-0" />
                      <span class="flex-1">
                        {edit().after
                          ? `Editing a message: the ${edit().after === 1 ? 'message' : `${edit().after} messages`} after it will be discarded when you send.`
                          : 'Editing your last message.'}
                      </span>
                      <button type="button" class="button h-7" title="Cancel (Esc)" onClick={() => endEdit(session.id)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </Show>
              <Input
                ref={(area) => (input = area)}
                outline={roleColor(session)}
                answering={answering() ?? undefined}
                text={answering()?.text ?? drafts[session.id] ?? ''}
                onText={(text) => (answering() ? answering()!.setText(text) : setDrafts(session.id, text))}
                onTab={() => {
                  const panel = document.getElementById('pending')
                  if (!panel) return false
                  ;(panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus()
                  return true
                }}
                running={running()}
                placeholder={
                  session.setup && !view()?.transcript.items.length
                    ? 'e.g. podman, Python 3.12 and uv, network on'
                    : undefined
                }
                send={prefs().send}
                images={draftImages[session.id] ?? []}
                refused={
                  answering()
                    ? undefined
                    : refusal(drafts[session.id] ?? '', modelOf(session.settings, lists[projectKey(session.project)]?.models))
                }
                onImage={(image) => setDraftImages(session.id, (list) => [...(list ?? []), image])}
                onSend={(text) => {
                  // Plain objects: a store's proxies cannot be sent to the main process.
                  const images = (draftImages[session.id] ?? []).map((image) => ({ ...image }))
                  const edit = editing[session.id]
                  if (edit) {
                    if (edit.compacted && !confirm('This message was compacted: editing it drops the summary, and the messages it summed up are sent again.')) return false
                    endEdit(session.id)
                    stick = true
                    void api.edit(session.id, edit.id, text, images)
                    return
                  }
                  setDraftImages(session.id, undefined!)
                  void api.prompt(session.id, text, images)
                }}
                onFiles={() => api.files(session.id)}
                onStop={stop}
                footer={
                  <SettingsRow
                    session={current()!}
                    {...lists[projectKey(session.project)]}
                    context={view()?.transcript.context ?? null}
                    estimated={view()?.transcript.estimated ?? false}
                    busy={running()}
                    onOpen={() => loadLists(session.id)}
                    onChange={(change) => configure(session.id, change)}
                    onSetup={(sandbox) => void setup(session.id, sandbox)}
                    onManage={() => {
                      setSettingsPage('sandboxes')
                      openSettings()
                    }}
                  />
                }
              />
            </>
          )}
        </Show>
      </main>
      {/* With a session on screen: its views beside the chat, then the strip of icons at the right edge and its panel. */}
      <Show when={current() && !settingsOpen() && shownViews()}>
        {(shown) => (
          <Views
            session={active()!}
            views={shown()}
            width={viewsWidth()}
            onResize={resizeViews}
            onResetWidth={() => (setViewsWidth(VIEWS_WIDTH), localStorage.removeItem('views-width'))}
            onSelect={(key) => setOpened(active()!, 'active', key)}
            onClose={closeView}
            refresh={refresh()}
            edits={(path) => edits().get(path) ?? []}
            onJump={jump}
            onOpenFile={(path) => openView({ kind: 'file', path })}
          />
        )}
      </Show>
      <Show when={current() && !settingsOpen()}>
        <RightBar
          content={(kind) =>
            kind === 'files' ? (
              <Show when={active()} keyed>
                {(id) => (
                  <FilesPanel
                    session={id}
                    current={activeFile()}
                    onOpen={(path) => openView({ kind: 'file', path })}
                    refresh={refresh()}
                  />
                )}
              </Show>
            ) : kind === 'changes' ? (
              <Show when={active()} keyed>
                {(id) => (
                  <ChangesPanel
                    session={id}
                    edited={[...edits()].map(([path, list]) => ({ path, count: list.length }))}
                    current={activeView() && viewId(activeView()!)}
                    onOpenDiff={(path) => openView({ kind: 'diff', path })}
                    onOpenEdits={(path) => openView({ kind: 'edits', path })}
                    refresh={refresh()}
                  />
                )}
              </Show>
            ) : undefined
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
      <Show when={quickOpen() && active()} keyed>
        {(id) => <QuickOpen session={id} onOpen={(path) => openView({ kind: 'file', path })} onClose={() => setQuickOpen(false)} />}
      </Show>
      <Lightbox />
      <MokaSetup />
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
  )
}

/** Answers as sent: a mention in your own answer becomes its plain path, as in a message. */
function cleanAnswers(answers: Answers): Answers {
  return Object.fromEntries(
    Object.entries(answers).map(([id, answer]) => [id, { ...answer, text: unmention(answer.text) }]),
  )
}
