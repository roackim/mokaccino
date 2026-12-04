import { ChevronDown, ChevronRight, Folder, FolderPlus, Plus, X } from 'lucide-solid'
import { createEffect, createSignal, For, Show } from 'solid-js'
import type { Project, SessionInfo } from '../../../core/events'

/** Sessions shown per project before "more…". */
const FEW = 5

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
  onRemoveProject: (project: Project) => void
  onRename: (id: string, title: string) => void
}

/** Projects, each with its sessions, newest first; "+ open project" at the bottom. */
export function Sidebar(props: SidebarProps) {
  return (
    <aside
      class="relative flex shrink-0 flex-col border-r border-line bg-bg text-[13px]"
      ref={(element) => createEffect(() => element.style.setProperty('width', `${props.width}px`))}
    >
      <div
        class="absolute top-0 -right-1 bottom-0 z-10 w-2 cursor-col-resize transition-colors hover:bg-accent/40"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the sidebar"
        onPointerDown={(event) => props.onResize(event)}
        onDblClick={() => props.onResetWidth()}
      />
      <div class="flex h-11 shrink-0 items-center justify-between pr-2 pl-4">
        <span class="text-[13px] text-text">Projects</span>
        <button
          type="button"
          class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
          title="Open a project folder"
          aria-label="Open project"
          onClick={() => props.onOpenProject()}
        >
          <FolderPlus size={15} />
        </button>
      </div>
      <nav class="flex-1 overflow-y-auto px-2 pb-2" aria-label="Projects and sessions">
        <For each={props.projects}>
          {(project) => (
            <ProjectGroup
              {...props}
              project={project}
              sessions={props.sessions.filter((session) => session.project.path === project.path)}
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
  const shown = () => (all() ? props.sessions : props.sessions.slice(0, FEW))
  const name = () => props.project.path.split('/').filter(Boolean).at(-1) ?? props.project.path

  return (
    <div class="mb-2">
      <div class="group flex h-7 items-center gap-1 rounded-ui pr-1 pl-1 hover:bg-raised">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-1 text-left"
          title={props.project.path}
          aria-expanded={!collapsed()}
          onClick={() => setCollapsed(!collapsed())}
        >
          <span class="text-muted">{collapsed() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
          <Folder size={14} class="shrink-0 text-muted" />
          <span class="ml-1 truncate text-bright">{name()}</span>
        </button>
        <button
          type="button"
          class="hidden size-6 items-center justify-center rounded-ui text-muted group-hover:flex hover:bg-hover hover:text-bright"
          title="Remove from the sidebar (its sessions stay on disk)"
          aria-label={`Remove ${name()} from the sidebar`}
          onClick={() => props.onRemoveProject(props.project)}
        >
          <X size={14} />
        </button>
        <button
          type="button"
          class="flex size-6 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
          title="New session"
          aria-label={`New session in ${name()}`}
          onClick={() => props.onCreate(props.project)}
        >
          <Plus size={14} />
        </button>
      </div>
      <Show when={!collapsed()}>
        <For each={shown()}>{(session) => <SessionRow {...props} session={session} />}</For>
        <Show when={props.sessions.length > FEW}>
          <button type="button" class="h-7 w-full rounded-ui pl-9 text-left text-[12px] text-muted hover:text-text" onClick={() => setAll(!all())}>
            {all() ? 'fewer' : `more… (${props.sessions.length - FEW})`}
          </button>
        </Show>
      </Show>
    </div>
  )
}

function SessionRow(props: SidebarProps & { session: SessionInfo }) {
  const [editing, setEditing] = createSignal(false)
  const active = () => props.active === props.session.id
  const finish = (title: string | undefined) => {
    setEditing(false)
    if (title !== undefined && title !== props.session.title) props.onRename(props.session.id, title)
  }

  return (
    <div class={`flex h-7 items-center gap-2.5 rounded-ui pr-2 pl-4 ${active() ? 'bg-hover' : 'hover:bg-raised'}`}>
      <StatusDot session={props.session} />
      <Show
        when={editing()}
        fallback={
          <button
            type="button"
            class={`min-w-0 flex-1 truncate text-left ${active() ? 'text-bright' : 'text-text'}`}
            title={`${props.session.title || 'New session'} (double-click to rename)`}
            aria-current={active() ? 'page' : undefined}
            onClick={() => props.onSelect(props.session.id)}
            onDblClick={() => setEditing(true)}
          >
            {props.session.title || <span class="text-muted">New session</span>}
          </button>
        }
      >
        <input
          class="field min-w-0 flex-1 py-0 text-[13px]"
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

/** One color per state, everywhere it shows (STYLE.md). */
export function StatusDot(props: { session: SessionInfo }) {
  const state = () => sessionState(props.session)
  const color: Record<string, string> = {
    running: 'bg-running',
    attention: 'bg-attention',
    done: 'bg-done',
    failed: 'bg-failed',
    none: 'border border-edge',
  }
  return <span class={`size-1.5 shrink-0 rounded-full ${color[state()]}`} title={state() === 'none' ? 'not run yet' : state()} />
}

/** running, attention (waits for you), done, failed, or none. */
export function sessionState(session: SessionInfo): 'running' | 'attention' | 'done' | 'failed' | 'none' {
  if (session.status === 'approval' || session.status === 'question') return 'attention'
  if (session.status === 'starting' || session.status === 'running') return 'running'
  if (session.status === 'crashed' || session.lastOutcome === 'failed') return 'failed'
  if (session.lastOutcome === 'done') return 'done'
  return 'none'
}
