import { ChevronDown, ChevronRight, File, Folder, FolderOpen, GitBranch, RefreshCw } from 'lucide-solid'
import { createEffect, createMemo, createResource, For, on, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import type { DirEntry, GitFile, GitState } from '../../../core/events'
import { PATH_DRAG } from '../mentions'

export interface FilesPanelProps {
  session: string
  /** The path open on screen, marked in the tree. */
  current?: string
  onOpen: (path: string) => void
  /** Goes up when the project may have changed (a turn ended): read again. */
  refresh: number
}

/** git's letter, its color and what it means. */
export const GIT_MARKS: Record<GitFile['status'], { color: string; title: string }> = {
  M: { color: 'text-attention', title: 'Modified' },
  A: { color: 'text-done', title: 'Added' },
  '?': { color: 'text-done', title: 'Untracked' },
  D: { color: 'text-failed', title: 'Deleted' },
  R: { color: 'text-attention', title: 'Renamed' },
  U: { color: 'text-failed', title: 'Conflicted' },
}

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)

/** The project's files as a tree (folders read when opened), with the repository's state. */
export function FilesPanel(props: FilesPanelProps) {
  const [tree, setTree] = createStore<{ folders: Record<string, DirEntry[] | Error>; open: Record<string, boolean> }>({
    folders: {},
    open: { '': true },
  })
  const read = async (folder: string) => {
    const entries = await window.mokaccino.entries(props.session, folder).catch((error: Error) => error)
    setTree('folders', folder, entries)
  }
  const [git, { refetch }] = createResource(() => props.session, (session) => window.mokaccino.git(session).catch(() => null))

  // Each change of the project: the open folders and git, read again.
  const again = () => {
    for (const [folder, open] of Object.entries(tree.open)) if (open) void read(folder)
    void refetch()
  }
  // eslint-disable-next-line solid/reactivity -- the panel is made again for another session
  void read('')
  createEffect(on(() => props.refresh, again, { defer: true }))

  const toggle = (folder: string) => {
    const opening = !tree.open[folder]
    setTree('open', folder, opening)
    if (opening && !tree.folders[folder]) void read(folder)
  }

  const changed = createMemo(() => new Map((git()?.files ?? []).map((file) => [file.path, file.status])))
  /** Folders holding a change, at any depth. */
  const changedFolders = createMemo(() => {
    const folders = new Set<string>()
    for (const path of changed().keys()) {
      const parts = path.split('/')
      for (let end = 1; end < parts.length; end++) folders.add(parts.slice(0, end).join('/'))
    }
    return folders
  })
  const ignored = (path: string, dir: boolean) => {
    const list = git()?.ignored ?? []
    return list.some((one) => (one.endsWith('/') ? `${path}/`.startsWith(one) : one === path)) || (dir && list.includes(`${path}/`))
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Show when={git()}>{(state) => <RepoLine state={state()} onRefresh={again} />}</Show>
      <div class="min-h-0 flex-1 overflow-auto pb-4" role="tree" aria-label="Files">
        <Branch folder="" depth={0} />
      </div>
    </div>
  )

  function Branch(inner: { folder: string; depth: number }) {
    const entries = () => tree.folders[inner.folder]
    return (
      <Show when={entries()} fallback={<Hint depth={inner.depth}>Reading…</Hint>}>
        {(listed) => (
          <Show when={Array.isArray(listed())} fallback={<Hint depth={inner.depth}>{(listed() as Error).message}</Hint>}>
            <Show when={(listed() as DirEntry[]).length || inner.depth} fallback={<Hint depth={0}>Empty folder.</Hint>}>
              <For each={listed() as DirEntry[]}>
                {(entry) => {
                  const path = join(inner.folder, entry.name)
                  const status = () => changed().get(path)
                  const dim = () => ignored(path, entry.dir)
                  const color = () =>
                    status() ? GIT_MARKS[status()!].color : entry.dir && changedFolders().has(path) ? 'text-attention' : dim() ? 'text-muted opacity-60' : ''
                  return (
                    <>
                      <button
                        type="button"
                        role="treeitem"
                        aria-expanded={entry.dir ? !!tree.open[path] : undefined}
                        aria-selected={props.current === path}
                        class={`flex h-6 w-full items-center gap-1.5 pr-2 text-left hover:bg-raised ${
                          props.current === path ? 'bg-hover text-bright' : 'text-text'
                        }`}
                        ref={(element) => element.style.setProperty('padding-left', `${8 + inner.depth * 12}px`)}
                        title={path}
                        draggable="true"
                        onDragStart={(event) => {
                          event.dataTransfer?.setData(PATH_DRAG, entry.dir ? `${path}/` : path)
                          event.dataTransfer?.setData('text/plain', path)
                          if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy'
                        }}
                        onClick={() => (entry.dir ? toggle(path) : props.onOpen(path))}
                      >
                        <span class="flex w-3 shrink-0 justify-center text-muted">
                          <Show when={entry.dir}>{tree.open[path] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</Show>
                        </span>
                        <span class={`shrink-0 ${color() || 'text-muted'}`}>
                          {entry.dir ? tree.open[path] ? <FolderOpen size={14} /> : <Folder size={14} /> : <File size={14} />}
                        </span>
                        <span class={`min-w-0 flex-1 truncate ${color()}`}>{entry.name}</span>
                        <Show when={status()}>
                          {(letter) => (
                            <span class={`shrink-0 font-mono text-small ${GIT_MARKS[letter()].color}`} title={GIT_MARKS[letter()].title}>
                              {letter() === '?' ? 'U' : letter() === 'U' ? '!' : letter()}
                            </span>
                          )}
                        </Show>
                      </button>
                      <Show when={entry.dir && tree.open[path]}>
                        <Branch folder={path} depth={inner.depth + 1} />
                      </Show>
                    </>
                  )
                }}
              </For>
            </Show>
          </Show>
        )}
      </Show>
    )
  }
}

function Hint(props: { depth: number; children: string }) {
  return (
    <div class="h-6 truncate text-small leading-6 text-muted" ref={(element) => element.style.setProperty('padding-left', `${26 + props.depth * 12}px`)}>
      {props.children}
    </div>
  )
}

/** The branch, how far from its upstream, and how many files changed. */
function RepoLine(props: { state: GitState; onRefresh: () => void }) {
  return (
    <div class="flex h-7 shrink-0 items-center gap-1.5 px-3 text-small text-muted">
      <GitBranch size={13} class="shrink-0" />
      <span class="min-w-0 truncate font-mono text-text">{props.state.branch ?? 'detached'}</span>
      <Show when={props.state.ahead}>
        <span class="font-mono" title="Commits ahead of its upstream">↑{props.state.ahead}</span>
      </Show>
      <Show when={props.state.behind}>
        <span class="font-mono" title="Commits behind its upstream">↓{props.state.behind}</span>
      </Show>
      <span class="flex-1" />
      <Show when={props.state.files.length}>
        <span title="Files changed">{props.state.files.length} changed</span>
      </Show>
      <button
        type="button"
        class="flex h-6 w-6 items-center justify-center rounded-ui hover:bg-hover hover:text-text"
        title="Read again"
        aria-label="Read the files again"
        onClick={() => props.onRefresh()}
      >
        <RefreshCw size={12} />
      </button>
    </div>
  )
}
