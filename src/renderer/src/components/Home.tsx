import { Coffee, FolderPlus, FolderInput, Plus, Settings as Gear } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { HostState, Project, SessionInfo } from '../../../core/events'
import { ago } from '../format'
import { SessionIcon } from './Sidebar'

export interface HomeProps {
  /** Recent sessions shown (0: none). */
  recent: number
  projects: Project[]
  /** Newest first. */
  sessions: SessionInfo[]
  drafted: (id: string) => boolean
  onSelect: (id: string) => void
  onCreate: (project: Project) => void
  onOpenProject: () => void
  onOpenRemote: () => void
  onSettings: () => void
  /** Each remote host of a project, as it is reached: a new session waits for it. */
  hosts: Record<string, HostState>
}

/** What the window shows with no session open: the mark, recent sessions, a way to start, the settings. */
export function Home(props: HomeProps) {
  const name = (project: Project) => project.path.split('/').filter(Boolean).at(-1) ?? project.path

  return (
    <div class="flex flex-1 justify-center overflow-y-auto">
      <div class="flex w-full max-w-[640px] flex-col gap-10 px-6 py-[12vh]">
        <header class="flex flex-col items-center gap-4">
          <Logo />
          <p class="text-label text-muted">A desktop for moka: every project, every session, side by side.</p>
        </header>

        <Show
          when={props.projects.length}
          fallback={
            <div class="flex flex-col items-center gap-3">
              <p class="text-text">Open a project folder to start your first session.</p>
              <div class="flex gap-2">
                <button type="button" class="button-primary" onClick={() => props.onOpenProject()}>
                  <FolderPlus size={15} /> Open a project
                </button>
                <button type="button" class="button" onClick={() => props.onOpenRemote()}>
                  <FolderInput size={15} /> Open a remote project
                </button>
              </div>
            </div>
          }
        >
          <Show when={props.sessions.length && props.recent}>
            <section class="flex flex-col gap-1">
              <h2 class="mb-1 px-2 text-small font-medium tracking-wide text-muted uppercase">Recent</h2>
              <For each={props.sessions.slice(0, props.recent)}>
                {(session, index) => (
                  <button
                    type="button"
                    class="group flex h-9 items-center gap-2.5 rounded-ui px-2 text-left hover:bg-raised"
                    onClick={() => props.onSelect(session.id)}
                  >
                    <SessionIcon session={session} drafted={props.drafted(session.id)} />
                    <span class="min-w-0 flex-1 truncate text-bright">{session.title || 'New session'}</span>
                    <span class="shrink-0 text-small text-muted">
                      {name(session.project)}
                      <Show when={session.project.host !== 'local'}>:{session.project.host}</Show>
                    </span>
                    <span class="w-16 shrink-0 text-right text-small text-muted">{ago(session.updated)}</span>
                    <Show when={index() < 9}>
                      <kbd class="hidden w-12 shrink-0 text-right font-mono text-meta text-muted group-hover:block">
                        Ctrl+{index() + 1}
                      </kbd>
                    </Show>
                  </button>
                )}
              </For>
            </section>
          </Show>

          <section class="flex flex-col gap-2">
            <h2 class="px-2 text-small font-medium tracking-wide text-muted uppercase">New session</h2>
            <div class="flex flex-wrap gap-2 px-2">
              <For each={props.projects}>
                {(project) => (
                  <button
                    type="button"
                    class="button"
                    title={project.host === 'local' ? project.path : `${project.host}:${project.path}`}
                    disabled={project.host !== 'local' && props.hosts[project.host]?.state !== 'ready'}
                    onClick={() => props.onCreate(project)}
                  >
                    <Plus size={14} class="text-muted" /> {name(project)}
                    <Show when={project.host !== 'local'}>
                      <span class="-ml-1 text-muted">:{project.host}</span>
                    </Show>
                  </button>
                )}
              </For>
              <button type="button" class="button text-muted" onClick={() => props.onOpenProject()}>
                <FolderPlus size={14} /> Open a project
              </button>
              <button type="button" class="button text-muted" onClick={() => props.onOpenRemote()}>
                <FolderInput size={14} /> Open a remote project
              </button>
            </div>
          </section>
        </Show>

        {/* The settings, from the start (the gear of the strip, Ctrl+, too). */}
        <div class="flex justify-center">
          <button type="button" class="button text-muted" title="Settings (Ctrl+,)" onClick={() => props.onSettings()}>
            <Gear size={14} /> Settings
            <kbd class="font-mono text-meta text-muted">Ctrl+,</kbd>
          </button>
        </div>
      </div>
    </div>
  )
}

/** The mark, as in the sidebar's header: the cup in coffee, the name `bright`. */
function Logo() {
  return (
    <div class="flex items-center gap-3.5" role="img" aria-label="mokaccino">
      <Coffee size={44} stroke-width={1.6} class="text-coffee" />
      <span class="text-[40px] font-semibold tracking-tight text-bright">mokaccino</span>
    </div>
  )
}
