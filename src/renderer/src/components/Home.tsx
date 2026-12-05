import { FolderPlus, Plus } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { Project, SessionInfo } from '../../../core/events'
import { ago } from '../format'
import { SessionIcon } from './Sidebar'

/** moka's banner (moka `ui/banner.py`): the letters and the cup, split at column 50. */
const ART = `                                                         ▒    ▒
                                                          ▒    ▒
                           █████                         ▒    ▒
                          ▒▒███                         ▄▄▄▄▄▄▄▄
  █████████████    ██████  ▒███ █████  ██████        ▄▀▀        ▀▀█▄▄▄
 ▒▒███▒▒███▒▒███  ███▒▒███ ▒███▒▒███  ▒▒▒▒▒███       ██▄▄▄▄▄▄▄▄▄▄█▒▀ ▀█
  ▒███ ▒███ ▒███ ▒███ ▒███ ▒██████▒    ███████       ████████████▒▒▄ ▄█
  ▒███ ▒███ ▒███ ▒███ ▒███ ▒███▒▒███  ███▒▒███        █████████▒▒▒▒█▀▀
  █████▒███ █████▒▒██████  ████ █████▒▒████████      ▄▄▀███▒▒▒▒▒▒▀▄▄
 ▒▒▒▒▒ ▒▒▒ ▒▒▒▒▒  ▒▒▒▒▒▒  ▒▒▒▒ ▒▒▒▒▒  ▒▒▒▒▒▒▒▒      ▀▀▄▄▄▄▄▄▄▄▄▄▄▄▄▀▀`
const LOGO_COLUMN = 50
/** Recent sessions shown. */
const RECENT = 6

export interface HomeProps {
  projects: Project[]
  /** Newest first. */
  sessions: SessionInfo[]
  drafted: (id: string) => boolean
  onSelect: (id: string) => void
  onCreate: (project: Project) => void
  onOpenProject: () => void
}

/** What the window shows with no session open: moka's banner, recent sessions, a way to start. */
export function Home(props: HomeProps) {
  const name = (project: Project) => project.path.split('/').filter(Boolean).at(-1) ?? project.path

  return (
    <div class="flex flex-1 justify-center overflow-y-auto">
      <div class="flex w-full max-w-[640px] flex-col gap-10 px-6 py-[12vh]">
        <header class="flex flex-col items-center gap-4">
          <Banner />
          <p class="text-[13px] text-muted">A desktop for moka: every project, every session, side by side.</p>
        </header>

        <Show
          when={props.projects.length}
          fallback={
            <div class="flex flex-col items-center gap-3">
              <p class="text-text">Open a project folder to start your first session.</p>
              <button type="button" class="button-primary" onClick={() => props.onOpenProject()}>
                <FolderPlus size={15} /> Open a project
              </button>
            </div>
          }
        >
          <Show when={props.sessions.length}>
            <section class="flex flex-col gap-1">
              <h2 class="mb-1 px-2 text-[12px] font-medium tracking-wide text-muted uppercase">Recent</h2>
              <For each={props.sessions.slice(0, RECENT)}>
                {(session, index) => (
                  <button
                    type="button"
                    class="group flex h-9 items-center gap-2.5 rounded-ui px-2 text-left hover:bg-raised"
                    onClick={() => props.onSelect(session.id)}
                  >
                    <SessionIcon session={session} drafted={props.drafted(session.id)} />
                    <span class="min-w-0 flex-1 truncate text-bright">{session.title || 'New session'}</span>
                    <span class="shrink-0 text-[12px] text-muted">{name(session.project)}</span>
                    <span class="w-16 shrink-0 text-right text-[12px] text-muted">{ago(session.updated)}</span>
                    <Show when={index() < 9}>
                      <kbd class="hidden w-12 shrink-0 text-right font-mono text-[11px] text-muted group-hover:block">
                        Ctrl+{index() + 1}
                      </kbd>
                    </Show>
                  </button>
                )}
              </For>
            </section>
          </Show>

          <section class="flex flex-col gap-2">
            <h2 class="px-2 text-[12px] font-medium tracking-wide text-muted uppercase">New session</h2>
            <div class="flex flex-wrap gap-2 px-2">
              <For each={props.projects}>
                {(project) => (
                  <button type="button" class="button" title={project.path} onClick={() => props.onCreate(project)}>
                    <Plus size={14} class="text-muted" /> {name(project)}
                  </button>
                )}
              </For>
              <button type="button" class="button text-muted" onClick={() => props.onOpenProject()}>
                <FolderPlus size={14} /> Open a project
              </button>
            </div>
          </section>
        </Show>
      </div>
    </div>
  )
}

/** A run of one block character on one line of the banner. */
interface Run {
  x: number
  y: number
  width: number
  char: string
  cup: boolean
}

/** The banner's runs: consecutive equal block characters, merged. */
function runs(): Run[] {
  const found: Run[] = []
  ART.split('\n').forEach((line, y) => {
    for (const match of line.matchAll(/█+|▀+|▄+|▒+/g)) {
      const x = match.index
      found.push({ x, y, width: match[0].length, char: match[0][0]!, cup: x >= LOGO_COLUMN })
    }
  })
  return found
}

/**
 * The banner drawn as shapes, not text: a font's block characters leave
 * seams. A cell is 1 wide and 2 high (a monospace cell); █ fills it, ▀ and ▄
 * fill a half, ▒ (the shading) fills it in a darker tone. The letters are
 * `bright`, the cup coffee.
 */
function Banner() {
  const lines = ART.split('\n')
  const columns = Math.max(...lines.map((line) => line.length))
  const fill = (run: Run) => {
    if (run.char === '▒') return run.cup ? 'var(--color-coffee)' : 'var(--color-edge)'
    return run.cup ? 'var(--color-coffee)' : 'var(--color-bright)'
  }
  return (
    <svg
      viewBox={`0 0 ${columns} ${lines.length * 2}`}
      class="w-[min(460px,100%)]"
      role="img"
      aria-label="moka"
      shape-rendering="crispEdges"
    >
      <For each={runs()}>
        {(run) => (
          <rect
            x={run.x}
            y={run.y * 2 + (run.char === '▄' ? 1 : 0)}
            width={run.width}
            height={run.char === '▀' || run.char === '▄' ? 1 : 2}
            fill={fill(run)}
            opacity={run.char === '▒' && run.cup ? 0.45 : 1}
          />
        )}
      </For>
    </svg>
  )
}
