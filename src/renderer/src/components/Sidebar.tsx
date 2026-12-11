import {
  Brain,
  ChevronDown,
  EyeOff,
  ChevronRight,
  Folder,
  FolderPlus,
  FolderInput,
  FolderSync,
  FolderX,
  Hand,
  LoaderCircle,
  MessageCircleQuestion,
  Pencil,
  PenLine,
  Plus,
  RefreshCw,
  Shrink,
  Trash2,
} from 'lucide-solid'
import { createEffect, createSignal, For, Match, Show, Switch, type JSX } from 'solid-js'
import { projectKey, type HostState, type Project, type SessionInfo } from '../../../core/events'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { ToolIcon } from './ToolLine'

export interface SidebarProps {
  /** In px; the inner edge drags it (double-click: back to the default). */
  width: number
  /** The window's side it is on (the setting): its border and edge on the inner side. */
  side: 'left' | 'right'
  onResize: (event: PointerEvent) => void
  onResetWidth: () => void
  projects: Project[]
  /** Every session, newest first. */
  sessions: SessionInfo[]
  active?: string
  onSelect: (id: string) => void
  onCreate: (project: Project) => void
  onOpenProject: () => void
  /** Opens the remote project dialog. */
  onOpenRemote: () => void
  /** Each remote host of a project, as it is reached. */
  hosts: Record<string, HostState>
  /** Tries an unreachable host again. */
  onReach: (host: string) => void
  /** Hides a project: its sessions stop and stay; opening it again brings them back. */
  onHideProject: (project: Project) => void
  /** Deletes a project's sessions for good and hides it (its folder stays). */
  onDeleteProject: (project: Project) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  /** Shows the home page. */
  onHome: () => void
  /** The project on screen (its key), if any. */
  shown?: string
  /** Shows a project (its tabs, its right panel), as a click on one of its sessions does. */
  onShowProject: (project: Project) => void
  /** Shows a project with a panel of the project panel open (its menu's "Files", "Changes"). */
  onShowPanel: (project: Project, panel: 'files' | 'changes') => void
  /** What the main view shows. */
  page: 'home' | 'settings' | 'session'
  /** Sessions shown per project before "more…". */
  few: number
  /** Whether the session's input holds a draft. */
  drafted: (id: string) => boolean
  /** The sidebar's scale (its text and rows), against the rest. */
  scale: number
}


/** Projects, each with its sessions, newest first; "+ open project" at the bottom. */
export function Sidebar(props: SidebarProps) {
  return (
    <aside
      class={`scaled relative flex shrink-0 flex-col bg-side text-ui ${props.side === 'right' ? 'divide-l' : 'divide-r'}`}
      ref={(element) =>
        createEffect(() => {
          element.style.setProperty('width', `${props.width}px`)
          element.style.setProperty('--scale', String(props.scale))
        })
      }
    >
      {/* An invisible grab area centered on the border; a thin line shows after a short hover, and while dragging. */}
      <div
        class={`group/edge absolute top-0 bottom-0 z-10 w-2 cursor-col-resize ${props.side === 'right' ? '-left-[3.5px]' : '-right-[3.5px]'}`}
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the sidebar"
        onPointerDown={(event) => props.onResize(event)}
        onDblClick={() => props.onResetWidth()}
      >
        <div class="mx-auto h-full w-0.5 transition-colors duration-150 group-hover/edge:bg-accent group-hover/edge:delay-200 group-active/edge:bg-accent group-active/edge:delay-0" />
      </div>
      <div class="flex h-10 shrink-0 items-center justify-between pr-2 pl-4">
        <button
          type="button"
          class={`-ml-2 flex h-7 items-center rounded-ui px-2 text-small font-medium tracking-wide uppercase hover:bg-raised hover:text-text ${
            props.page === 'home' ? 'text-text' : 'text-muted'
          }`}
          title="Home (Ctrl+0)"
          aria-label="Projects, and home"
          aria-current={props.page === 'home' ? 'page' : undefined}
          onClick={() => props.onHome()}
        >
          Projects
        </button>
        <span class="flex items-center gap-0.5">
          <button
            type="button"
            class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
            title="Open a project folder (Ctrl+O)"
            aria-label="Open project"
            onClick={() => props.onOpenProject()}
          >
            <FolderPlus size={15} />
          </button>
          <button
            type="button"
            class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
            title="Open a remote project folder (Ctrl+Shift+O)"
            aria-label="Open remote project"
            onClick={() => props.onOpenRemote()}
          >
            <FolderInput size={15} />
          </button>
        </span>
      </div>
      <nav class="flex-1 overflow-y-auto px-2 pb-2" aria-label="Projects and sessions">
        <For each={props.projects}>
          {(project) => (
            <ProjectGroup
              {...props}
              project={project}
              sessions={props.sessions.filter((session) => projectKey(session.project) === projectKey(project))}
            />
          )}
        </For>
      </nav>
    </aside>
  )
}

/** What a project's right-click menu does. */
type ProjectAction = 'new' | 'files' | 'changes' | 'copy-path' | 'reveal' | 'reach' | 'fold' | 'hide' | 'delete'

function ProjectGroup(props: SidebarProps & { project: Project; sessions: SessionInfo[] }) {
  const [collapsed, setCollapsed] = createSignal(false)
  const [all, setAll] = createSignal(false)
  // Deleting takes two clicks, as a session's: the trash, then "Delete 3 sessions?" (gone if the pointer leaves).
  const [confirming, setConfirming] = createSignal(false)
  /** The right-click menu, at the pointer. */
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  const shown = () => (all() ? props.sessions : props.sessions.slice(0, props.few))
  const name = () => props.project.path.split('/').filter(Boolean).at(-1) ?? props.project.path
  const remote = () => props.project.host !== 'local'
  /** The project on screen (a session of it, or itself with none open): its folder in yellow. */
  const current = () => props.page === 'session' && props.shown === projectKey(props.project)
  const folderTone = () => `shrink-0 ${current() ? 'text-attention' : 'text-muted'}`
  /** A remote project's host, as it is reached (`ready` once its sessions are listed). */
  const reach = (): HostState =>
    remote() ? (props.hosts[props.project.host] ?? { state: 'connecting' }) : { state: 'ready' }

  /** The menu's rows: what the hover buttons do, and more. */
  const menuItems = (): (MenuItem<ProjectAction> | 'line')[] => {
    const ready = reach().state === 'ready'
    return [
      { label: 'New session', act: 'new', disabled: !ready },
      { label: 'Files', act: 'files', disabled: !ready },
      { label: 'Changes', act: 'changes', disabled: !ready },
      'line',
      { label: 'Copy path', act: 'copy-path' },
      ...(remote()
        ? reach().state === 'unreachable'
          ? [{ label: `Reach ${props.project.host} again`, act: 'reach' as const }]
          : []
        : [{ label: 'Open in the file manager', act: 'reveal' as const }]),
      'line',
      { label: collapsed() ? 'Unfold' : 'Fold', act: 'fold' },
      { label: 'Hide', act: 'hide' },
      { label: props.sessions.length ? 'Delete its sessions…' : 'Delete…', act: 'delete', danger: true, disabled: !ready },
    ]
  }
  const act = (action: ProjectAction) => {
    setMenu(undefined)
    const project = props.project
    if (action === 'new') props.onCreate(project)
    else if (action === 'files' || action === 'changes') props.onShowPanel(project, action)
    else if (action === 'copy-path') void window.mokaccino.copy(remote() ? `${project.host}:${project.path}` : project.path)
    else if (action === 'reveal') void window.mokaccino.reveal(project.path).catch(() => {})
    else if (action === 'reach') props.onReach(project.host)
    else if (action === 'fold') setCollapsed(!collapsed())
    else if (action === 'hide') props.onHideProject(project)
    // As the trash on hover: "Delete 3 sessions?", red, on the row.
    else if (action === 'delete') setConfirming(true)
  }

  return (
    <div>
      <div
        class={`group relative flex h-7 items-center gap-1 rounded-ui pr-1 pl-1 hover:bg-raised ${menu() ? 'bg-raised' : ''}`}
        onMouseLeave={() => !menu() && setConfirming(false)}
        onContextMenu={(event) => {
          event.preventDefault()
          setConfirming(false)
          setMenu({ x: event.clientX, y: event.clientY })
        }}
      >
        <Show when={menu()}>
          {(at) => <ContextMenu x={at().x} y={at().y} items={menuItems()} onAct={act} onClose={() => setMenu(undefined)} />}
        </Show>
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-1 text-left"
          title={
            !remote()
              ? props.project.path
              : `${props.project.host}:${props.project.path}${reach().state === 'unreachable' ? ` (unreachable: ${reach().error ?? 'not reached'})` : ''}`
          }
          aria-expanded={!collapsed()}
          onClick={() => {
            // Shown, and its sessions unfolded; a click on the project on screen folds it.
            if (props.shown === projectKey(props.project) || collapsed()) setCollapsed(!collapsed())
            props.onShowProject(props.project)
          }}
        >
          <span class="text-muted">{collapsed() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
          {/* A remote project: a folder with an arrow in (as the open-remote button); its host in the tooltip. */}
          <Switch fallback={<Folder size={14} class={folderTone()} />}>
            <Match when={remote() && reach().state === 'connecting'}>
              <FolderSync size={14} class={folderTone()} aria-label="Connecting" />
            </Match>
            <Match when={remote() && reach().state === 'unreachable'}>
              <FolderX size={14} class={folderTone()} />
            </Match>
            <Match when={remote()}>
              <FolderInput size={14} class={folderTone()} />
            </Match>
          </Switch>
          <span class={`ml-1 truncate ${reach().state === 'ready' ? 'text-bright' : 'text-muted'}`}>{name()}</span>
          {/* Folded: its most urgent session's sign, so nothing waits out of sight. */}
          <Show when={collapsed() && urgent(props.sessions)}>
            {(session) => (
              <span class="ml-1.5">
                <SessionIcon session={session()} drafted={false} />
              </span>
            )}
          </Show>
        </button>
        {/* On hover only, as a session's: hide (deletes nothing), the action (a new session, or try an
            unreachable host again), then delete, red, at the far right, where a session's delete is. */}
        <Show
          when={confirming()}
          fallback={
            <RowActions class="bg-raised">
              <RowButton
                label={`Hide ${name()}: its sessions stop and stay ${remote() ? 'on the host' : 'on disk'}; opening it again brings them back`}
                onClick={() => props.onHideProject(props.project)}
              >
                <EyeOff size={14} />
              </RowButton>
              <Switch>
                <Match when={reach().state === 'ready'}>
                  <RowButton label={`New session in ${name()}`} onClick={() => props.onCreate(props.project)}>
                    <Plus size={14} />
                  </RowButton>
                </Match>
                <Match when={reach().state === 'unreachable'}>
                  <RowButton
                    label={`Unreachable: ${reach().error ?? 'not reached'}. Try again.`}
                    onClick={() => props.onReach(props.project.host)}
                  >
                    <RefreshCw size={14} />
                  </RowButton>
                </Match>
                <Match when={reach().state === 'connecting'}>
                  <span class="size-6" />
                </Match>
              </Switch>
              {/* Only once its sessions are known (a remote host reached). */}
              <Show when={reach().state === 'ready'} fallback={<span class="size-6" />}>
                <RowButton
                  tone="danger"
                  label={`Delete ${name()}'s sessions for good (the folder stays)`}
                  onClick={() => setConfirming(true)}
                >
                  <Trash2 size={14} />
                </RowButton>
              </Show>
            </RowActions>
          }
        >
          <button
            type="button"
            class="absolute top-1/2 right-1 h-6 -translate-y-1/2 rounded-ui bg-failed px-2 text-label font-medium text-bg hover:brightness-110"
            ref={(element) => queueMicrotask(() => element.focus())}
            onClick={() => {
              setConfirming(false)
              props.onDeleteProject(props.project)
            }}
            onBlur={() => setConfirming(false)}
            onKeyDown={(event) => event.key === 'Escape' && (event.preventDefault(), setConfirming(false))}
          >
            {props.sessions.length === 0
              ? 'Delete?'
              : `Delete ${props.sessions.length} session${props.sessions.length === 1 ? '' : 's'}?`}
          </button>
        </Show>
      </div>
      <Show when={!collapsed()}>
        {/* The sessions, each on a branch from its project (├, └ for the last), from under the chevron. */}
        <div class="ml-[11px]">
          <For each={shown()}>
            {(session) => (
              <div class="branch">
                <SessionRow {...props} session={session} />
              </div>
            )}
          </For>
          <Show when={props.sessions.length > props.few}>
            <div class="branch">
              <button
                type="button"
                class="h-7 w-full rounded-ui pl-[26px] text-left text-label text-muted hover:text-text"
                onClick={() => setAll(!all())}
              >
                {all() ? 'fewer' : `more… (${props.sessions.length - props.few})`}
              </button>
            </div>
          </Show>
        </div>
      </Show>
    </div>
  )
}

/** What a session's row needs (the sidebar's, the project panel's Sessions). */
export type SessionRowProps = Pick<SidebarProps, 'active' | 'onSelect' | 'onRename' | 'onDelete' | 'drafted'> & { session: SessionInfo }

/** A session's row: its state icon and title; rename and delete on hover. */
export function SessionRow(props: SessionRowProps) {
  const [editing, setEditing] = createSignal(false)
  // Deleting takes two clicks: the trash, then "Delete?" (gone if the pointer leaves).
  const [confirming, setConfirming] = createSignal(false)
  const active = () => props.active === props.session.id
  /** Bright while it does something, waits for you, has news, or is on screen; else dimmed. */
  const tone = () => {
    const state = sessionState(props.session)
    const live = state === 'running' || state === 'attention' || props.session.unseen
    return live || active() ? 'text-bright' : 'text-muted'
  }
  const finish = (title: string | undefined) => {
    // Once: Enter or Escape ends the field, whose blur then comes too.
    if (!editing()) return
    setEditing(false)
    if (title !== undefined && title !== props.session.title) props.onRename(props.session.id, title)
  }

  return (
    <div
      class={`group relative flex h-7 items-center gap-1.5 rounded-ui pr-1 pl-1.5 ${active() ? 'bg-hover' : 'hover:bg-raised'}`}
      onMouseLeave={() => setConfirming(false)}
    >
      <SessionIcon session={props.session} drafted={props.drafted(props.session.id)} />
      <Show
        when={editing()}
        fallback={
          <>
            <button
              type="button"
              class={`min-w-0 flex-1 truncate text-left ${tone()}`}
              title={props.session.title || 'New session'}
              aria-current={active() ? 'page' : undefined}
              onClick={() => props.onSelect(props.session.id)}
              onDblClick={() => setEditing(true)}
            >
              {props.session.title || <span class="text-muted">New session</span>}
            </button>
            <Show
              when={confirming()}
              fallback={
                <RowActions class={active() ? 'bg-hover' : 'bg-raised'}>
                  <RowButton label="Rename" onClick={() => setEditing(true)}>
                    <Pencil size={14} />
                  </RowButton>
                  <RowButton tone="danger" label="Delete" onClick={() => setConfirming(true)}>
                    <Trash2 size={14} />
                  </RowButton>
                </RowActions>
              }
            >
              <button
                type="button"
                class="absolute top-1/2 right-1 h-6 -translate-y-1/2 rounded-ui bg-failed px-2 text-label font-medium text-bg hover:brightness-110"
                ref={(element) => queueMicrotask(() => element.focus())}
                onClick={() => props.onDelete(props.session.id)}
                onBlur={() => setConfirming(false)}
                onKeyDown={(event) => event.key === 'Escape' && (event.preventDefault(), setConfirming(false))}
              >
                Delete?
              </button>
            </Show>
          </>
        }
      >
        <input
          class="field mr-1 min-w-0 flex-1 py-0 text-ui"
          value={props.session.title}
          aria-label="Session title"
          ref={(element) => queueMicrotask(() => element.select())}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish(event.currentTarget.value)
            if (event.key === 'Escape') {
              event.preventDefault()
              finish(undefined)
            }
          }}
          onBlur={(event) => finish(event.currentTarget.value)}
        />
      </Show>
    </div>
  )
}

/**
 * A row's buttons (a project's, a session's): only while the row is hovered,
 * or reached with the keyboard (not merely clicked: the row would keep them),
 * over the end of the row on the row's own background, so nothing moves.
 */
function RowActions(props: { class: string; children: JSX.Element }) {
  return (
    <span
      class={`absolute top-1/2 right-1 hidden -translate-y-1/2 items-center gap-0.5 rounded-ui pl-1 group-hover:flex group-has-[:focus-visible]:flex ${props.class}`}
    >
      {props.children}
    </span>
  )
}

/**
 * A row's icon button, the same everywhere in the sidebar: `danger` (remove,
 * delete: always the last, at the far right) in `failed`, else `muted`.
 */
function RowButton(props: { label: string; tone?: 'danger'; onClick: () => void; children: JSX.Element }) {
  const tone = () => (props.tone === 'danger' ? 'text-failed' : 'text-muted hover:text-bright')
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class={`flex size-6 items-center justify-center rounded-ui hover:bg-edge/60 ${tone()}`}
      onClick={(event) => {
        event.stopPropagation()
        props.onClick()
      }}
    >
      {props.children}
    </button>
  )
}

/**
 * What a session is doing, at a glance, in moka's colors: while a turn runs,
 * its current step in `doing` (the tool's icon, a brain while thinking, a
 * pen while writing); `attention` when it waits for you; then a dot, `done`
 * or `failed`, only while not seen; then a pencil if a draft waits in its input;
 * else a hollow dot.
 */
export function SessionIcon(props: { session: SessionInfo; drafted: boolean }) {
  const state = () => sessionState(props.session)
  return (
    <span class="flex size-3.5 shrink-0 items-center justify-center" title={describe(props.session, props.drafted)}>
      {/* Nothing new: a hollow dot (filled: unread, hollow: read). */}
      <Switch fallback={<Dot class="border border-muted" />}>
        <Match when={props.session.status === 'approval'}>
          <Hand size={13} class="text-attention" />
        </Match>
        <Match when={props.session.status === 'question'}>
          <MessageCircleQuestion size={13} class="text-attention" />
        </Match>
        <Match when={state() === 'running' && props.session.activity}>
          {(activity) => (
            <Switch>
              <Match when={activity().doing === 'tool' && activity()}>
                {(tool) => <ToolIcon name={(tool() as { tool: string }).tool} class="text-doing" />}
              </Match>
              <Match when={activity().doing === 'thinking'}>
                <Brain size={13} class="text-doing" />
              </Match>
              <Match when={activity().doing === 'writing'}>
                <PenLine size={13} class="text-doing" />
              </Match>
              <Match when={activity().doing === 'compacting'}>
                <Shrink size={13} class="text-doing" />
              </Match>
            </Switch>
          )}
        </Match>
        <Match when={state() === 'running'}>
          <LoaderCircle size={13} class="animate-spin text-doing" />
        </Match>
        {/* An ended turn is news until seen; then nothing. */}
        <Match when={props.session.unseen && state() === 'failed'}>
          <Dot class="bg-failed" />
        </Match>
        <Match when={props.session.unseen && state() === 'done'}>
          <Dot class="bg-done" />
        </Match>
        <Match when={props.drafted}>
          <Pencil size={12} class="text-muted" />
        </Match>
      </Switch>
    </span>
  )
}

function Dot(props: { class: string }) {
  return <span class={`size-1.5 rounded-full ${props.class}`} />
}

function describe(session: SessionInfo, drafted: boolean): string {
  if (session.status === 'approval') return 'Waiting for your approval'
  if (session.status === 'question') return 'Waiting for your answer'
  const activity = session.activity
  if (sessionState(session) === 'running') {
    if (!activity) return 'Starting'
    if (activity.doing === 'tool') return `Running ${activity.tool}`
    return activity.doing === 'thinking' ? 'Thinking' : activity.doing === 'writing' ? 'Writing' : 'Compacting'
  }
  if (drafted) return 'Draft not sent'
  const state = sessionState(session)
  const unseen = session.unseen ? ', not seen yet' : ''
  return state === 'done' ? `Done${unseen}` : state === 'failed' ? `Failed${unseen}` : 'Not run yet'
}

/** The session to show on a folded project: waiting for you, then new failed, new done, then running. */
function urgent(sessions: SessionInfo[]): SessionInfo | undefined {
  const rank = (session: SessionInfo) => {
    const state = sessionState(session)
    if (state === 'attention') return 4
    if (session.unseen && state === 'failed') return 3
    if (session.unseen && state === 'done') return 2
    return state === 'running' ? 1 : 0
  }
  const best = sessions.reduce<SessionInfo | undefined>((top, one) => (rank(one) > (top ? rank(top) : 0) ? one : top), undefined)
  return best
}

/** running, attention (waits for you), done, failed, or none. */
export function sessionState(session: SessionInfo): 'running' | 'attention' | 'done' | 'failed' | 'none' {
  if (session.status === 'approval' || session.status === 'question') return 'attention'
  if (session.status === 'starting' || session.status === 'running') return 'running'
  if (session.status === 'crashed' || session.lastOutcome === 'failed') return 'failed'
  if (session.lastOutcome === 'done') return 'done'
  return 'none'
}
