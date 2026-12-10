import { CornerDownLeft, Folder, FolderOpen } from 'lucide-solid'
import { createMemo, createResource, createSignal, For, onMount, Show } from 'solid-js'
import { matchFolders, splitTyped } from '../folders'

/** An IPC error, without Electron's wrapping. */
const plain = (error: unknown) =>
  String((error as Error).message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

/**
 * Ctrl+O, "Open a project": a folder of this machine by its path, typed as
 * in a shell (`~/`, Tab to go into the chosen folder), as Ctrl+E opens a
 * file. Enter opens the chosen folder (the first row: the folder typed).
 */
export function FolderPicker(props: { start: string; onOpen: (path: string) => Promise<void>; onClose: () => void }) {
  // eslint-disable-next-line solid/reactivity -- where it starts; typing moves it
  const [typed, setTyped] = createSignal(props.start)
  const [chosen, setChosen] = createSignal(0)
  const [failure, setFailure] = createSignal('')
  const [opening, setOpening] = createSignal(false)
  const split = createMemo(() => splitTyped(typed()))
  // The folder listed, read once per folder typed (the name after it only filters).
  const [listed] = createResource(
    () => split().dir,
    (dir) => window.mokaccino.folders('local', dir.length > 1 ? dir.replace(/\/$/, '') : dir).catch((error: unknown) => ({ path: '', folders: [] as string[], error: plain(error) })),
  )
  /** The rows: the folder typed itself (with nothing after its `/`), then its folders that match. */
  const rows = createMemo(() => {
    const now = listed()
    if (!now?.path) return []
    const base = now.path === '/' ? '' : now.path
    const names = matchFolders(now.folders, split().part).map((name) => ({ name, path: `${base}/${name}` }))
    return split().part ? names : [{ name: '.', path: now.path }, ...names]
  })
  let input!: HTMLInputElement
  let list!: HTMLDivElement
  onMount(() => {
    input.focus()
    input.setSelectionRange(typed().length, typed().length)
  })

  const type = (text: string) => {
    setTyped(text)
    setChosen(0)
    setFailure('')
  }
  const move = (by: number) => {
    const count = rows().length
    if (!count) return
    setChosen((now) => (now + by + count) % count)
    queueMicrotask(() => list.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }))
  }
  /** Into a folder: its path typed, with a `/`, its folders listed. */
  const enter = (row: { name: string; path: string } | undefined) => {
    if (!row || row.name === '.') return
    type(`${split().dir}${row.name}/`)
    input.focus()
  }
  const open = async (path: string | undefined) => {
    if (!path || opening()) return
    setOpening(true)
    setFailure('')
    try {
      await props.onOpen(path)
    } catch (error) {
      setFailure(plain(error))
    } finally {
      setOpening(false)
    }
  }
  const name = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path

  return (
    <div class="fixed inset-0 z-40" onMouseDown={(event) => event.target === event.currentTarget && props.onClose()}>
      <div
        class="mx-auto mt-16 w-[560px] max-w-[calc(100%-2rem)] overflow-hidden rounded-box border border-edge bg-panel shadow-xl shadow-black"
        role="dialog"
        aria-label="Open a project"
      >
        <input
          ref={input}
          class="h-10 w-full border-b border-line bg-transparent px-3 font-mono text-label text-bright outline-none placeholder:text-muted"
          placeholder="~/a/folder"
          aria-label="Folder"
          spellcheck={false}
          value={typed()}
          onInput={(event) => type(event.currentTarget.value)}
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
            } else if (event.key === 'Tab' && !event.shiftKey) {
              event.preventDefault()
              enter(rows()[chosen()] ?? rows().find((row) => row.name !== '.'))
            } else if (event.key === 'Enter') {
              event.preventDefault()
              void open(rows()[chosen()]?.path)
            }
          }}
        />
        <div ref={list} class="max-h-80 overflow-y-auto p-1 text-ui" role="listbox" aria-label="Folders">
          <Show
            when={rows().length}
            fallback={
              <div class="px-2.5 py-1 text-muted">
                {listed.loading ? 'Reading…' : ((listed() as { error?: string } | undefined)?.error ?? 'No folder matches.')}
              </div>
            }
          >
            <For each={rows()}>
              {(row, index) => (
                <div
                  role="option"
                  aria-selected={index() === chosen()}
                  class="flex h-7 cursor-pointer items-center gap-2 rounded-ui px-2.5 aria-selected:bg-hover"
                  title={row.path}
                  onMouseMove={() => setChosen(index())}
                  // A click goes in (the folder typed: opens it); a double click opens.
                  onClick={() => (row.name === '.' ? void open(row.path) : enter(row))}
                  onDblClick={() => void open(row.path)}
                >
                  <Show when={row.name === '.'} fallback={<Folder size={14} class="shrink-0 text-muted" />}>
                    <FolderOpen size={14} class="shrink-0 text-accent" />
                  </Show>
                  <span class="min-w-0 truncate text-text">
                    {row.name === '.' ? <>Open <span class="text-bright">{name(row.path)}</span></> : row.name}
                  </span>
                  <Show when={index() === chosen()}>
                    <span class="ml-auto flex shrink-0 items-center gap-1 text-meta text-muted">
                      <Show when={row.name !== '.'}>
                        <kbd class="font-mono">Tab</kbd> go in ·
                      </Show>
                      <CornerDownLeft size={11} /> open
                    </span>
                  </Show>
                </div>
              )}
            </For>
          </Show>
        </div>
        <Show when={failure() || opening()}>
          <div class={`border-t border-line px-3 py-1.5 text-label ${failure() ? 'text-failed' : 'text-muted'}`} role={failure() ? 'alert' : 'status'}>
            {failure() || 'Opening…'}
          </div>
        </Show>
      </div>
    </div>
  )
}
