import {
  ChevronDown,
  EyeOff,
  ChevronRight,
  Folder,
  Shield,
  ShieldOff,
  FolderPlus,
  FolderInput,
  FolderSync,
  FolderX,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-solid'
import { createEffect, createSignal, For, Match, on, Show, Switch } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { defaultSandbox } from '../default-sandboxes'
import { projectKey, type HostState, type Project, type SessionInfo } from '../../../shared'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { api } from '../api'
import { ConfirmDelete, RowActions, RowButton, SessionIcon, SessionRow, sessionState } from './SessionRow'
import { folderName } from '../views'

export interface SidebarProps {
  /** The sandbox a project runs in, as its shield shows it (green only while it runs): its classes and words; undefined: none, or unknown. */
  sandboxShield?: (project: Project) => { look: string; says: string } | undefined
  /** A click on a project's shield: its sandbox, in a popover at `x`, `y`. */
  onShield?: (project: Project, x: number, y: number) => void
  /** A right-click on it: everything that can be done to its sandbox (start, stop…), at the pointer. */
  onShieldMenu?: (project: Project, x: number, y: number) => void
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
  /** Starts a chat's conversation over (asked first). */
  onReset?: (id: string) => void
  /** Shows the home page. */
  onHome: () => void
  /** The project on screen (its key), if any. */
  shown?: string
  /** Shows a project (its tabs, its right panel), as a click on one of its sessions does. */
  onShowProject: (project: Project) => void
  /** Shows a project with its files, or its uncommitted changes in a tab (its menu's "Files", "Uncommitted changes"). */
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

/** Projects, each with its sessions, newest first; opening a project is in the header. */
export function Sidebar(props: SidebarProps) {
  // Set after the first projects are drawn folded (an effect runs once its render is done).
  createEffect(() => {
    if (props.projects.length) listed = true
  })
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

/** Whether the first list of projects is shown: those after it start unfolded. */
let listed = false

/** What a project's right-click menu does. */
type ProjectAction = 'new' | 'files' | 'changes' | 'copy-path' | 'reveal' | 'reach' | 'fold' | 'hide' | 'delete'

function ProjectGroup(props: SidebarProps & { project: Project; sessions: SessionInfo[] }) {
  const shield = () => props.sandboxShield?.(props.project)
  const shieldText = () => {
    const name = defaultSandbox(props.project)
    return name ? `Sandbox ${shield()?.says ?? name}` : 'No sandbox'
  }
  // Folded when the window opens; a project added later starts unfolded.
  const [collapsed, setCollapsed] = createSignal(!listed)
  const [all, setAll] = createSignal(false)
  // Deleting takes two clicks, as a session's: the trash, then "Delete 3 sessions?" (gone if the pointer leaves).
  const [confirming, setConfirming] = createSignal(false)
  /** The right-click menu, at the pointer. */
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  const shown = () => (all() ? props.sessions : props.sessions.slice(0, props.few))
  const name = () => folderName(props.project.path)
  const remote = () => props.project.host !== 'local'
  /** The project on screen (a session of it, or itself with none open): its folder in yellow. */
  const current = () => props.page === 'session' && props.shown === projectKey(props.project)
  // Unfolded when it comes on screen (a session opened from the home page or the palette).
  createEffect(on(current, (now) => now && setCollapsed(false), { defer: true }))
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
      { label: 'Uncommitted changes', act: 'changes', disabled: !ready },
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
    else if (action === 'copy-path') void api.copy(remote() ? `${project.host}:${project.path}` : project.path)
    else if (action === 'reveal') void api.reveal(project.path).catch(() => {})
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
        aria-current={current() ? 'true' : undefined}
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
          {/* The arrow folds or unfolds, nothing more: the project on screen stays. */}
          <span
            class="-my-1 flex items-center self-stretch rounded-ui text-muted hover:text-text"
            title={collapsed() ? 'Unfold' : 'Fold'}
            data-fold
            onClick={(event) => {
              event.stopPropagation()
              setCollapsed(!collapsed())
            }}
          >
            {collapsed() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
          </span>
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
          <span class={`ml-1 truncate ${reach().state !== 'ready' ? 'text-muted' : current() ? 'font-semibold text-bright' : 'text-text'}`}>{name()}</span>
          {/* Its default sandbox: a shield in its state's tone (green, filled, only while it runs), or slashed with none (red on the project shown). */}
          <Show when={reach().state === 'ready' && defaultSandbox(props.project) !== undefined}>
            {/* A click: the sandbox in a popover (the project is not shown for it). */}
            <span
              class="-my-1 ml-1 flex shrink-0 items-center self-stretch rounded-ui px-0.5 hover:bg-hover"
              title={shieldText()}
              data-shield
              onClick={(event) => {
                event.stopPropagation()
                const box = event.currentTarget.getBoundingClientRect()
                props.onShield?.(props.project, box.left, box.bottom + 4)
              }}
              onContextMenu={(event) => {
                if (!defaultSandbox(props.project) || !props.onShieldMenu) return
                event.preventDefault()
                event.stopPropagation()
                props.onShieldMenu(props.project, event.clientX, event.clientY)
              }}
            >
              <Dynamic
                component={defaultSandbox(props.project) ? Shield : ShieldOff}
                size={12}
                class={defaultSandbox(props.project) ? (shield()?.look ?? 'text-muted') : current() ? 'text-failed' : 'text-muted'}
                aria-label={shieldText()}
              />
            </span>
          </Show>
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
          <ConfirmDelete
            text={
              props.sessions.length === 0 ? 'Delete?' : `Delete ${props.sessions.length} session${props.sessions.length === 1 ? '' : 's'}?`
            }
            onDelete={() => {
              setConfirming(false)
              props.onDeleteProject(props.project)
            }}
            onCancel={() => setConfirming(false)}
          />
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

