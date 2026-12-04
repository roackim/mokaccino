import { ChevronDown, ChevronRight, FolderPlus, Plus, X } from 'lucide-solid'
import { createSignal, For, Show } from 'solid-js'
import type { Project, SessionInfo } from '../../../core/events'

/** Sessions shown per project before "more…". */
const FEW = 5

export interface SidebarProps {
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
    <aside class="flex w-60 shrink-0 flex-col border-r border-line bg-panel text-[13px]">
      <nav class="flex-1 overflow-y-auto py-2" aria-label="Projects and sessions">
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
      <button
        type="button"
        class="flex h-9 items-center gap-2 border-t border-line px-3 text-muted hover:bg-raised hover:text-text"
        onClick={() => props.onOpenProject()}
      >
        <FolderPlus size={14} /> open project
      </button>
    </aside>
  )
}

function ProjectGroup(props: SidebarProps & { project: Project; sessions: SessionInfo[] }) {
  const [collapsed, setCollapsed] = createSignal(false)
  const [all, setAll] = createSignal(false)
  const shown = () => (all() ? props.sessions : props.sessions.slice(0, FEW))
  const name = () => props.project.path.split('/').filter(Boolean).at(-1) ?? props.project.path

  return (
    <div class="mb-1">
      <div class="group flex h-7 items-center gap-1 px-2 hover:bg-raised">
        <button
          type="button"
          class="flex min-w-0 flex-1 items-center gap-1 text-left"
          title={props.project.path}
          aria-expanded={!collapsed()}
          onClick={() => setCollapsed(!collapsed())}
        >
          <span class="text-muted">{collapsed() ? <ChevronRight size={14} /> : <ChevronDown size={14} />}</span>
          <span class="truncate font-medium">{name()}</span>
        </button>
        <button
          type="button"
          class="hidden rounded-ui p-0.5 text-muted group-hover:block hover:text-text"
          title="Remove from the sidebar (its sessions stay on disk)"
          aria-label={`Remove ${name()} from the sidebar`}
          onClick={() => props.onRemoveProject(props.project)}
        >
          <X size={14} />
        </button>
        <button
          type="button"
          class="rounded-ui p-0.5 text-muted hover:text-text"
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
          <button type="button" class="h-6 w-full pl-8 text-left text-muted hover:text-text" onClick={() => setAll(!all())}>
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
    <div class={`flex h-7 items-center gap-2 pr-2 pl-6 ${active() ? 'bg-raised' : 'hover:bg-raised'}`}>
      <StatusDot session={props.session} />
      <Show
        when={editing()}
        fallback={
          <button
            type="button"
            class={`min-w-0 flex-1 truncate text-left ${active() ? 'text-accent' : ''}`}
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
    none: 'border border-muted',
  }
  return <span class={`size-2 shrink-0 rounded-full ${color[state()]}`} title={state() === 'none' ? 'not run yet' : state()} />
}

/** running, attention (waits for you), done, failed, or none. */
export function sessionState(session: SessionInfo): 'running' | 'attention' | 'done' | 'failed' | 'none' {
  if (session.status === 'approval' || session.status === 'question') return 'attention'
  if (session.status === 'starting' || session.status === 'running') return 'running'
  if (session.status === 'crashed' || session.lastOutcome === 'failed') return 'failed'
  if (session.lastOutcome === 'done') return 'done'
  return 'none'
}
