import { FolderTree, GitCompareArrows, SlidersHorizontal } from 'lucide-solid'
import { For, Show, createEffect, type Component, type JSX } from 'solid-js'

/** The panels the strip of icons opens, at the window's right edge. */
export type PanelKind = 'files' | 'changes' | 'session'

const PANELS: { kind: PanelKind; title: string; icon: Component<{ size?: number }>; empty: string }[] = [
  { kind: 'files', title: 'Files', icon: FolderTree, empty: "The project's files and the repository's state." },
  { kind: 'changes', title: 'Changes', icon: GitCompareArrows, empty: 'What changed since the last commit.' },
  { kind: 'session', title: 'Role & sandbox', icon: SlidersHorizontal, empty: "The chat's role and sandbox, the project's and the global ones." },
]

export interface RightBarProps {
  /** The panel shown, or none. */
  open: PanelKind | null
  /** Shows a panel, or hides it (null). */
  onOpen: (kind: PanelKind | null) => void
  /** The panel's width. */
  width: number
  onResize: (event: PointerEvent) => void
  onResetWidth: () => void
  /** What a panel holds; nothing yet: what it will hold, in one line. */
  content: (kind: PanelKind) => JSX.Element | undefined
}

/** The strip of icons at the right edge, and the panel its icons open (Ctrl+B shows or hides it). */
export function RightBar(props: RightBarProps) {
  const shown = () => PANELS.find((panel) => panel.kind === props.open)
  return (
    <>
      <Show when={shown()}>
        {(panel) => (
          <aside
            class="relative flex shrink-0 flex-col border-l border-line bg-bg text-ui"
            aria-label={panel().title}
            ref={(element) => createEffect(() => element.style.setProperty('width', `${props.width}px`))}
          >
            {/* The same edge as the sidebar's, on the left. */}
            <div
              class="group/edge absolute top-0 bottom-0 -left-[3.5px] z-10 w-2 cursor-col-resize"
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the panel"
              onPointerDown={(event) => props.onResize(event)}
              onDblClick={() => props.onResetWidth()}
            >
              <div class="mx-auto h-full w-0.5 transition-colors duration-150 group-hover/edge:bg-accent group-hover/edge:delay-200 group-active/edge:bg-accent group-active/edge:delay-0" />
            </div>
            <div class="flex h-10 shrink-0 items-center px-4 text-small font-medium tracking-wide text-muted uppercase">
              {panel().title}
            </div>
            {props.content(panel().kind) ?? <div class="px-4 text-label text-muted">{panel().empty}</div>}
          </aside>
        )}
      </Show>
      <nav class="flex w-10 shrink-0 flex-col items-center gap-1 border-l border-line bg-bg pt-1.5" aria-label="Panels">
        <For each={PANELS}>
          {(panel) => (
            <button
              type="button"
              class={`flex h-8 w-8 items-center justify-center rounded-ui hover:bg-hover ${
                props.open === panel.kind ? 'bg-hover text-bright' : 'text-muted hover:text-text'
              }`}
              title={`${panel.title} (Ctrl+B)`}
              aria-label={panel.title}
              aria-pressed={props.open === panel.kind}
              onClick={() => props.onOpen(props.open === panel.kind ? null : panel.kind)}
            >
              <panel.icon size={16} />
            </button>
          )}
        </For>
      </nav>
    </>
  )
}
