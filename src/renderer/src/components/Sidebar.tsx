import {
  Brain,
  ChevronDown,
  Coffee,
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
  Settings as Gear,
  Shrink,
  Trash2,
  X,
} from 'lucide-solid'
import { createEffect, createSignal, For, Match, Show, Switch, type JSX } from 'solid-js'
import { projectKey, type HostState, type Project, type SessionInfo } from '../../../core/events'
import { ToolIcon } from './ToolLine'

export interface SidebarProps {
  /** In px; the right edge drags it (double-click: back to the default). */
  width: number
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
  onRemoveProject: (project: Project) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  /** Shows the home page. */
  onHome: () => void
  /** Shows the settings page. */
  onSettings: () => void
  /** What the main view shows. */
  page: 'home' | 'settings' | 'session'
  /** Sessions shown per project before "more…". */
  few: number
  /** Whether the session's input holds a draft. */
  drafted: (id: string) => boolean
}

/** The time, to the minute: a session turns old while the window stays open. */
const [now, setNow] = createSignal(Date.now())
setInterval(() => setNow(Date.now()), 60_000)
/** Untouched for a day: its title greys. */
const OLD = 24 * 60 * 60 * 1000

/** Projects, each with its sessions, newest first; "+ open project" at the bottom. */
export function Sidebar(props: SidebarProps) {
  return (
    <aside
      class="relative flex shrink-0 flex-col border-r border-line bg-bg text-[13px]"
      ref={(element) => createEffect(() => element.style.setProperty('width', `${props.width}px`))}
    >
      {/* An invisible grab area centered on the border; a thin line shows after a short hover, and while dragging. */}
      <div
        class="group/edge absolute top-0 -right-[3.5px] bottom-0 z-10 w-2 cursor-col-resize"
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
          class={`-ml-2 flex h-7 items-center gap-2 rounded-ui px-2 hover:bg-raised ${props.page === 'home' ? 'text-bright' : 'text-text'}`}
          title="Home (Ctrl+0)"
          aria-label="Home"
          aria-current={props.page === 'home' ? 'page' : undefined}
          onClick={() => props.onHome()}
        >
          <Coffee size={14} class="text-coffee" />
          <span class="font-medium">mokaccino</span>
        </button>
        <span class="flex items-center gap-0.5">
          <button
            type="button"
            class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
            title="Open a project folder"
            aria-label="Open project"
            onClick={() => props.onOpenProject()}
          >
            <FolderPlus size={15} />
          </button>
          <button
            type="button"
            class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
            title="Open a remote project folder"
            aria-label="Open remote project"
            onClick={() => props.onOpenRemote()}
          >
            <FolderInput size={15} />
          </button>
          <button
            type="button"
            class={`flex size-7 items-center justify-center rounded-ui hover:bg-hover hover:text-bright ${props.page === 'settings' ? 'bg-hover text-bright' : 'text-muted'}`}
            title="Settings (Ctrl+,)"
            aria-label="Settings"
            aria-current={props.page === 'settings' ? 'page' : undefined}
            onClick={() => props.onSettings()}
          >
            <Gear size={15} />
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

function ProjectGroup(props: SidebarProps & { project: Project; sessions: SessionInfo[] }) {
  const [collapsed, setCollapsed] = createSignal(false)
  const [all, setAll] = createSignal(false)
  const shown = () => (all() ? props.sessions : props.sessions.slice(0, props.few))
  const name = () => props.project.path.split('/').filter(Boolean).at(-1) ?? props.project.path
  const remote = () => props.project.host !== 'local'
  /** A remote project's host, as it is reached (`ready` once its sessions are listed). */
  const reach = (): HostState =>
    remote() ? (props.hosts[props.project.host] ?? { state: 'connecting' }) : { state: 'ready' }

  return (
    <div>
      <div class="group flex h-6 items-center gap-1 rounded-ui pr-1 pl-1 hover:bg-raised">
        <button
          type="button"
          class="flex min-w-20 flex-1 items-center gap-1 text-left"
          title={remote() ? `${props.project.host}:${props.project.path}` : props.project.path}
          aria-expanded={!collapsed()}
          onClick={() => setCollapsed(!collapsed())}
        >
          <span class="text-muted">{collapsed() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
          {/* A remote project: a folder with an arrow in (as the open-remote button); its host on the right. */}
          <Switch fallback={<Folder size={14} class="shrink-0 text-muted" />}>
            <Match when={remote() && reach().state === 'connecting'}>
              <FolderSync size={14} class="shrink-0 text-muted" aria-label="Connecting" />
            </Match>
            <Match when={remote() && reach().state === 'unreachable'}>
              <FolderX size={14} class="shrink-0 text-muted" />
            </Match>
            <Match when={remote()}>
              <FolderInput size={14} class="shrink-0 text-muted" />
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
        <Show when={remote()}>
          <span class="max-w-[40%] min-w-0 shrink-[4] truncate text-[12px] text-muted">{props.project.host}</span>
        </Show>
        <Show when={reach().state === 'unreachable'}>
          <button
            type="button"
            class="flex size-5 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
            title={`Unreachable: ${reach().error ?? 'not reached'}. Try again.`}
            aria-label={`${props.project.host} is unreachable: try again`}
            onClick={() => props.onReach(props.project.host)}
          >
            <RefreshCw size={13} />
          </button>
        </Show>
        <button
          type="button"
          class="hidden size-5 items-center justify-center rounded-ui text-muted group-hover:flex hover:bg-hover hover:text-bright"
          title={remote() ? 'Remove from the sidebar (its sessions stay on the host)' : 'Remove from the sidebar (its sessions stay on disk)'}
          aria-label={`Remove ${name()} from the sidebar`}
          onClick={() => props.onRemoveProject(props.project)}
        >
          <X size={14} />
        </button>
        <button
          type="button"
          class="flex size-5 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright disabled:invisible"
          disabled={reach().state !== 'ready'}
          title="New session"
          aria-label={`New session in ${name()}`}
          onClick={() => props.onCreate(props.project)}
        >
          <Plus size={14} />
        </button>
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
                class="h-6 w-full rounded-ui pl-[26px] text-left text-[12px] text-muted hover:text-text"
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

function SessionRow(props: SidebarProps & { session: SessionInfo }) {
  const [editing, setEditing] = createSignal(false)
  // Deleting takes two clicks: the trash, then "Delete?" (gone if the pointer leaves).
  const [confirming, setConfirming] = createSignal(false)
  const active = () => props.active === props.session.id
  /** News or on screen: bright; untouched for a day (and nothing going on): muted. */
  const tone = () => {
    if (active() || props.session.unseen) return 'text-bright'
    const quiet = ['done', 'failed', 'none'].includes(sessionState(props.session))
    return quiet && now() - Date.parse(props.session.updated) > OLD ? 'text-muted' : 'text-text'
  }
  const finish = (title: string | undefined) => {
    setEditing(false)
    if (title !== undefined && title !== props.session.title) props.onRename(props.session.id, title)
  }

  return (
    <div
      class={`group flex h-6 items-center gap-1.5 rounded-ui pr-1 pl-1.5 ${active() ? 'bg-hover' : 'hover:bg-raised'}`}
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
                <span class="hidden shrink-0 items-center group-focus-within:flex group-hover:flex">
                  <RowButton label="Rename" onClick={() => setEditing(true)}>
                    <Pencil size={13} />
                  </RowButton>
                  <RowButton label="Delete" danger onClick={() => setConfirming(true)}>
                    <Trash2 size={13} />
                  </RowButton>
                </span>
              }
            >
              <button
                type="button"
                class="h-5 shrink-0 rounded-ui bg-failed px-1.5 text-[12px] font-medium text-bg hover:brightness-110"
                ref={(element) => queueMicrotask(() => element.focus())}
                onClick={() => props.onDelete(props.session.id)}
                onBlur={() => setConfirming(false)}
                onKeyDown={(event) => event.key === 'Escape' && setConfirming(false)}
              >
                Delete?
              </button>
            </Show>
          </>
        }
      >
        <input
          class="field mr-1 min-w-0 flex-1 py-0 text-[13px]"
          value={props.session.title}
          aria-label="Session title"
          ref={(element) => queueMicrotask(() => element.select())}
          onKeyDown={(event) => {
            if (event.key === 'Enter') finish(event.currentTarget.value)
            if (event.key === 'Escape') finish(undefined)
          }}
          onBlur={(event) => finish(event.currentTarget.value)}
        />
      </Show>
    </div>
  )
}

/** A small icon button in a row, shown on hover. */
function RowButton(props: { label: string; danger?: boolean; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class={`flex size-5 items-center justify-center rounded-ui text-muted hover:bg-line ${props.danger ? 'hover:text-failed' : 'hover:text-bright'}`}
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
