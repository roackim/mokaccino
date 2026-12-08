import { File, FileImage, FileText, X } from 'lucide-solid'
import { createEffect, For, Show } from 'solid-js'
import { baseName, fileShape, viewId, type SessionViews, type View } from '../views'
import { FileView } from './FileView'

export interface ViewsProps {
  session: string
  views: SessionViews
  /** The views' width, dragged by their left edge. */
  width: number
  onResize: (event: PointerEvent) => void
  onResetWidth: () => void
  onSelect: (id: string) => void
  onClose: (id: string) => void
  /** Goes up when the project may have changed (a turn ended): files are read again. */
  refresh: number
}

const iconOf = (view: View) => {
  const shape = fileShape(view.path)
  return shape === 'image' ? FileImage : shape === 'markdown' || shape === 'text' ? FileText : File
}

/** The views beside the chat: a row of tabs, the active one under it. */
export function Views(props: ViewsProps) {
  const active = () => props.views.open.find((view) => viewId(view) === props.views.active) ?? props.views.open[0]
  return (
    <section
      class="relative flex min-w-[240px] shrink flex-col border-l border-line bg-bg"
      aria-label="Views"
      ref={(element) => createEffect(() => element.style.setProperty('width', `${props.width}px`))}
    >
      {/* The same edge as the sidebar's, on the left. */}
      <div
        class="group/edge absolute top-0 bottom-0 -left-[3.5px] z-10 w-2 cursor-col-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the views"
        onPointerDown={(event) => props.onResize(event)}
        onDblClick={() => props.onResetWidth()}
      >
        <div class="mx-auto h-full w-0.5 transition-colors duration-150 group-hover/edge:bg-accent group-hover/edge:delay-200 group-active/edge:bg-accent group-active/edge:delay-0" />
      </div>
      <div class="flex h-10 shrink-0 items-center gap-1 overflow-x-auto px-2" role="tablist">
        <For each={props.views.open}>
          {(view) => {
            const id = viewId(view)
            const current = () => active() && viewId(active()!) === id
            const Icon = iconOf(view)
            return (
              <div
                class={`group/tab flex h-7 shrink-0 items-center gap-1.5 rounded-ui pr-1 pl-2.5 text-ui ${
                  current() ? 'bg-hover text-bright' : 'text-muted hover:bg-raised hover:text-text'
                }`}
                role="tab"
                aria-selected={current()}
                title={view.path}
                onAuxClick={(event) => event.button === 1 && props.onClose(id)}
              >
                <button type="button" class="flex items-center gap-1.5" onClick={() => props.onSelect(id)}>
                  <Icon size={14} class="shrink-0" />
                  <span class="max-w-48 truncate">{baseName(view.path)}</span>
                </button>
                <button
                  type="button"
                  class={`flex h-5 w-5 items-center justify-center rounded-ui hover:bg-edge ${
                    current() ? '' : 'invisible group-hover/tab:visible'
                  }`}
                  title="Close"
                  aria-label={`Close ${baseName(view.path)}`}
                  onClick={() => props.onClose(id)}
                >
                  <X size={12} />
                </button>
              </div>
            )
          }}
        </For>
      </div>
      <Show when={active()} keyed>
        {(view) => <FileView session={props.session} path={view.path} refresh={props.refresh} />}
      </Show>
    </section>
  )
}
