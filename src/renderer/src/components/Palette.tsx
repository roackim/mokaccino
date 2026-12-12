import { ChevronRight, File } from 'lucide-solid'
import { createMemo, createResource, createSignal, For, onMount, Show, untrack } from 'solid-js'
import type { Project } from '../../../shared'
import { canRun, rankCommands, whyNot, type Command } from '../commands'
import { rank } from '../mentions'
import { baseName } from '../views'
import { errorText } from '../notices'
import { api } from '../api'
import { persisted } from '../persisted'
import { createPalette } from './ui/palette'

/** The commands run last, newest first: first in the list before anything is typed. */
const recent = persisted<string[]>('palette-recent', [], (text) => {
  const value = JSON.parse(text) as unknown
  return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : undefined
})

/**
 * As VS Code's: Ctrl+E a file of the project by a few letters of its path
 * (ranked as the `@` picker ranks), Ctrl+P a command (its query starts
 * with `>`; typed or erased, it switches). A file needs a project on
 * screen; the commands are always there.
 */
export function Palette(props: {
  /** What it opens on. */
  start: 'files' | 'commands'
  /** The project on screen, for its files; none: commands only. */
  where?: Project
  commands: Command[]
  onOpen: (path: string) => void
  onClose: () => void
}) {
  // What it opens on, read once: the query then decides.
  const [query, setQuery] = createSignal(untrack(() => (props.start === 'commands' || !props.where ? '>' : '')))
  const commanding = () => query().startsWith('>') || !props.where
  const [files] = createResource(
    () => !commanding() && props.where,
    (where) => api.files(where),
  )
  type Row = { kind: 'file'; path: string } | { kind: 'command'; command: Command }
  // A failed read's error first (reading a failed resource throws): said in the list.
  const rows = createMemo<Row[]>(() =>
    commanding()
      ? rankCommands(props.commands, query().replace(/^>/, ''), recent()).map((command) => ({ kind: 'command' as const, command }))
      : files.error
        ? []
        : rank(files() ?? [], query().trim()).map((path) => ({ kind: 'file' as const, path })),
  )
  let input!: HTMLInputElement
  let list!: HTMLDivElement
  const { chosen, setChosen, keys } = createPalette(() => rows().length, () => list, () => props.onClose())
  onMount(() => input.focus())

  /** Why the command picked cannot run, said under the field. */
  const [warning, setWarning] = createSignal<string>()
  const run = (row: Row | undefined) => {
    if (!row) return
    if (row.kind === 'command' && !canRun(row.command)) return setWarning(whyNot(row.command))
    props.onClose()
    if (row.kind === 'file') return props.onOpen(row.path)
    recent.set([row.command.id, ...recent().filter((id) => id !== row.command.id)].slice(0, 20))
    row.command.run()
  }
  const empty = () =>
    commanding()
      ? 'No command matches.'
      : files.error
        ? `Cannot list the files: ${errorText(files.error)}`
        : files.loading
          ? 'Reading the project…'
          : 'No file matches.'

  return (
    <div class="fixed inset-0 z-40" onMouseDown={(event) => event.target === event.currentTarget && props.onClose()}>
      <div
        class="mx-auto mt-16 w-[600px] max-w-[calc(100%-2rem)] overflow-hidden rounded-box border border-edge bg-panel shadow-xl shadow-black"
        role="dialog"
        aria-label={commanding() ? 'Run a command' : 'Open a file'}
      >
        <input
          ref={input}
          class="h-10 w-full border-b border-line bg-transparent px-3 text-ui text-bright outline-none placeholder:text-muted"
          placeholder={commanding() ? 'A command' : 'A file of the project; > for a command'}
          aria-label={commanding() ? 'Command' : 'File'}
          spellcheck={false}
          value={query()}
          onInput={(event) => {
            setQuery(event.currentTarget.value)
            setChosen(0)
            setWarning(undefined)
          }}
          onKeyDown={(event) => {
            if (keys(event)) return
            if (event.key === 'Enter') {
              event.preventDefault()
              run(rows()[chosen()])
            }
          }}
        />
        <Show when={warning()}>
          <div role="alert" class="border-b border-line px-3 py-1.5 text-small text-attention">
            {warning()}
          </div>
        </Show>
        <div
          ref={list}
          class={`max-h-96 overflow-y-auto p-1 text-label ${commanding() ? '' : 'font-mono'}`}
          role="listbox"
          aria-label={commanding() ? 'Commands' : 'Files'}
        >
          <Show when={rows().length} fallback={<div class="px-2.5 py-1 text-muted">{empty()}</div>}>
            <For each={rows()}>
              {(row, index) => (
                <div
                  role="option"
                  aria-selected={index() === chosen()}
                  class="flex h-8 cursor-pointer items-center gap-2 rounded-ui px-2.5 aria-selected:bg-hover"
                  aria-disabled={row.kind === 'command' && !canRun(row.command) ? 'true' : undefined}
                  onMouseMove={() => setChosen(index())}
                  onClick={() => run(row)}
                >
                  <Show
                    when={row.kind === 'command' && row.command}
                    fallback={
                      <>
                        <File size={13} class="shrink-0 text-muted" />
                        <span class="shrink-0 text-text">{baseName((row as { path: string }).path)}</span>
                        <span class="min-w-0 truncate text-muted">
                          {(row as { path: string }).path.slice(0, (row as { path: string }).path.length - baseName((row as { path: string }).path).length).replace(/\/$/, '')}
                        </span>
                      </>
                    }
                  >
                    {(command) => (
                      <>
                        <span class="shrink-0 text-muted">{command().group}</span>
                        <ChevronRight size={12} class="-mx-1 shrink-0 text-muted/60" />
                        <span class={`min-w-0 flex-1 truncate ${canRun(command()) ? 'text-text' : 'text-muted/70'}`}>{command().label}</span>
                        <Show
                          when={canRun(command())}
                          fallback={<span class="shrink-0 text-small text-muted/70 italic">{whyNot(command())}</span>}
                        >
                          <Show when={command().keys}>
                            <span class="shrink-0 font-mono text-meta text-muted">{command().keys}</span>
                          </Show>
                        </Show>
                      </>
                    )}
                  </Show>
                </div>
              )}
            </For>
          </Show>
        </div>
      </div>
    </div>
  )
}
