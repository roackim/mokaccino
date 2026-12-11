import { File } from 'lucide-solid'
import { createMemo, createResource, createSignal, For, onMount, Show } from 'solid-js'
import type { Project } from '../../../shared'
import { rank } from '../mentions'
import { baseName } from '../views'
import { errorText } from '../notices'
import { api } from '../api'

/**
 * Ctrl+E: a file of the project by a few letters of its path, opened as a
 * view. The list is the project's (git's, else a walk: no moka needed),
 * ranked as the `@` picker ranks.
 */
export function QuickOpen(props: { where: Project; onOpen: (path: string) => void; onClose: () => void }) {
  const [files] = createResource(
    () => props.where,
    (where) => api.files(where),
  )
  const [query, setQuery] = createSignal('')
  const [chosen, setChosen] = createSignal(0)
  // Its error read first (reading a failed resource throws): said in the list.
  const found = createMemo(() => (files.error ? [] : rank(files() ?? [], query().trim())))
  let input!: HTMLInputElement
  let list!: HTMLDivElement
  onMount(() => input.focus())

  const move = (by: number) => {
    const count = found().length
    if (!count) return
    setChosen((now) => (now + by + count) % count)
    list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }
  const open = (path: string | undefined) => {
    if (!path) return
    props.onOpen(path)
    props.onClose()
  }

  return (
    <div class="fixed inset-0 z-40" onMouseDown={(event) => event.target === event.currentTarget && props.onClose()}>
      <div
        class="mx-auto mt-16 w-[560px] max-w-[calc(100%-2rem)] overflow-hidden rounded-box border border-edge bg-panel shadow-xl shadow-black"
        role="dialog"
        aria-label="Open a file"
      >
        <input
          ref={input}
          class="h-10 w-full border-b border-line bg-transparent px-3 text-ui text-bright outline-none placeholder:text-muted"
          placeholder="Open a file of the project"
          aria-label="File"
          spellcheck={false}
          value={query()}
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            setChosen(0)
          }}
          onKeyDown={(event) => {
            // Esc closes this, not the turn (the window's own Esc stops it).
            if (event.key === 'Escape') {
              event.stopPropagation()
              props.onClose()
            } else if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) {
              event.preventDefault()
              move(1)
            } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) {
              event.preventDefault()
              move(-1)
            } else if (event.key === 'Enter') {
              event.preventDefault()
              open(found()[chosen()])
            }
          }}
        />
        <div ref={list} class="max-h-80 overflow-y-auto p-1 font-mono text-label" role="listbox" aria-label="Files">
          <Show
            when={found().length}
            fallback={<div class="px-2.5 py-1 text-muted">{files.error ? `Cannot list the files: ${errorText(files.error)}` : files.loading ? 'Reading the project…' : 'No file matches.'}</div>}
          >
            <For each={found()}>
              {(path, index) => (
                <div
                  role="option"
                  aria-selected={index() === chosen()}
                  class="flex cursor-pointer items-center gap-2 rounded-ui px-2.5 py-1 aria-selected:bg-hover"
                  onMouseMove={() => setChosen(index())}
                  onClick={() => open(path)}
                >
                  <File size={13} class="shrink-0 text-muted" />
                  <span class="shrink-0 text-text">{baseName(path)}</span>
                  <span class="min-w-0 truncate text-muted">{path.slice(0, path.length - baseName(path).length).replace(/\/$/, '')}</span>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>
    </div>
  )
}
