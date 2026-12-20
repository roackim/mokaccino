import { ChevronDown, ChevronRight, FileImage, FileText, Folder, FolderOpen, GitBranch, LoaderCircle, RefreshCw, X } from 'lucide-solid'
import { errorText } from '../notices'
import { createEffect, createMemo, createSignal, For, on, onCleanup, onMount, Show, type JSX } from 'solid-js'
import { createStore, produce, reconcile } from 'solid-js/store'
import { projectKey, type DirEntry, type FileChange, type GitState, type Project } from '../../../shared'
import { within } from '../layout'
import { FILE_DRAG, PATH_DRAG } from '../mentions'
import { ContextMenu, type MenuItem as Item } from './ContextMenu'
import { api } from '../api'
import { keptRead, statuses } from '../git-cache'
import { gitLetter, GIT_MARKS } from '../git-marks'
import { baseName, fileShape, sizeText } from '../views'
import { Loading } from './ui/Loading'
import { Modal } from './ui/Modal'
import { NameInput } from './ui/NameInput'

export interface FilesPanelProps {
  /** The project on screen (no session needed). */
  project: Project
  /** The project's folder (on its host): "Copy path" starts there. */
  root: string
  /** A delete goes to the system's trash (the setting, on this machine: a remote host has none). */
  trash: boolean
  /** A delete for good asks once more (the setting). */
  confirmPermanent: boolean
  /** In bytes: a copy in from outside bigger than this asks first (the setting; none: never). */
  warnOver?: number
  /** The path open on screen, marked in the tree. */
  current?: string
  /** Opens a file: as a preview, or kept (`keep`: a double click, a file just made). */
  onOpen: (path: string, keep?: boolean) => void
  /** Goes up when the project may have changed (a turn ended): read again. */
  refresh: number
  /** The tree changed the project (and what moved or went, for the open tabs). */
  onChanged: (change: { moved?: [string, string]; deleted?: string }) => void
}

/** A drag from the tree itself (a move or a copy), beside the path a chat takes. */
const TREE_DRAG = 'application/x-mokaccino-tree'

const join = (folder: string, name: string) => (folder ? `${folder}/${name}` : name)
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
/** An IPC error, without Electron's wrapping. */

/** A pasted image's name, as screenshots are named: "Pasted image 2026-12-10 16-30-05.png". */
function pastedName(type: string, now = new Date()): string {
  const extension = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }[type] ?? type.replace(/^image\//, '').replace(/\W.*/, '')
  const two = (n: number) => String(n).padStart(2, '0')
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
  return `Pasted image ${day} ${two(now.getHours())}-${two(now.getMinutes())}-${two(now.getSeconds())}.${extension || 'png'}`
}

/** A file's bytes as base64 (fails for a folder). */
function base64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'))
    reader.onload = () => {
      const url = String(reader.result)
      resolve(url.slice(url.indexOf(',') + 1))
    }
    reader.readAsDataURL(file)
  })
}

/** A drag from outside the window (files from the desktop or a file manager). */
const outside = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files') && !event.dataTransfer.types.includes(TREE_DRAG)

/** What the inline name field is for: a new file or folder in `folder`, or a rename. */
type Editing = { kind: 'new'; folder: string; dir: boolean } | { kind: 'rename'; path: string; dir: boolean }

/** The right-click menu: at the pointer, for an entry (none: the project itself). */
interface Menu {
  x: number
  y: number
  path?: string
  dir: boolean
  /** Delete was clicked once, and a delete for good asks: the next click deletes. */
  confirming?: boolean
}

/**
 * The project's files as a tree (folders read when opened), with the
 * repository's state; and the file operations (FOUNDATIONAL_DECISIONS.md,
 * "The workspace", changed 2026-12-10): a right-click menu, cut / copy /
 * paste, rename, delete (to the trash, or for good: the settings), and
 * drag and drop (a move; with Ctrl, a copy).
 */
export function FilesPanel(props: FilesPanelProps) {
  const [tree, setTree] = createStore<{ folders: Record<string, DirEntry[] | Error>; open: Record<string, boolean> }>({
    folders: {},
    open: { '': true },
  })
  const read = async (folder: string) => {
    const entries = await api.entries(props.project, folder).catch((error: Error) => error)
    setTree('folders', folder, Array.isArray(entries) ? reconcile(entries, { key: 'name' }) : entries)
  }
  // Its status as last read, at once (the panel comes back), then read again.
  // eslint-disable-next-line solid/reactivity -- keptRead tracks it: a resource's source
  const git = keptRead(statuses, () => {
    const project = props.project
    return { key: projectKey(project), read: () => api.git(project).catch(() => null) }
  })
  const refetch = git.refetch

  // Each change of the project: the open folders and git, read again.
  const again = () => {
    for (const [folder, open] of Object.entries(tree.open)) if (open) void read(folder)
    void refetch()
  }
  // eslint-disable-next-line solid/reactivity -- the panel is made again for another project
  void read('')
  createEffect(on(() => props.refresh, again, { defer: true }))

  const toggle = (folder: string) => {
    const opening = !tree.open[folder]
    setTree('open', folder, opening)
    // Read each time it opens (what it held before shows meanwhile): it may have changed while closed.
    if (opening) void read(folder)
  }
  const reveal = (folder: string) => {
    if (folder && !tree.open[folder]) toggle(folder)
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

  // ── File operations ────────────────────────────────────────────────
  /** The entry last clicked or reached with the keyboard: what the keys act on. */
  const [selected, setSelected] = createSignal<{ path: string; dir: boolean }>()
  /** What Ctrl+C / Ctrl+X took: pasted as a copy, or moved. */
  const [clip, setClip] = createSignal<{ path: string; cut: boolean }>()
  const [editing, setEditing] = createSignal<Editing>()
  const [menu, setMenu] = createSignal<Menu>()
  const [failure, setFailure] = createSignal<string>()
  /** The entry being dragged, and the folder it would land in ('' the project). */
  const [dragging, setDragging] = createSignal<string>()
  const [dropTarget, setDropTarget] = createSignal<string>()

  /** Runs an operation; its error shows above the tree. The path it made, or undefined. */
  const run = async (change: FileChange): Promise<string | undefined> => {
    setFailure(undefined)
    try {
      const made = await api.change(props.project, change)
      const gone = change.op === 'move' ? change.from : change.op === 'delete' ? change.path : undefined
      if (gone) {
        setTree(
          produce((state) => {
            const shifted = (folder: string) =>
              change.op === 'move' ? `${made}${folder.slice(gone.length)}` : undefined
            for (const folder of Object.keys(state.open)) {
              if (!within(folder, gone)) continue
              const next = shifted(folder)
              const open = state.open[folder]!
              delete state.open[folder]
              if (next !== undefined) state.open[next] = open
            }
            for (const folder of Object.keys(state.folders)) {
              if (!within(folder, gone)) continue
              const next = shifted(folder)
              const entries = state.folders[folder]!
              delete state.folders[folder]
              if (next !== undefined) state.folders[next] = entries
            }
          }),
        )
      }
      if (gone && clip() && within(clip()!.path, gone)) setClip(undefined)
      if (gone && selected() && within(selected()!.path, gone)) setSelected(undefined)
      props.onChanged(change.op === 'move' ? { moved: [change.from, made] } : change.op === 'delete' ? { deleted: change.path } : {})
      return made
    } catch (error) {
      setFailure(errorText(error))
      return undefined
    }
  }

  /** The folder a new entry or a paste goes in, for an entry (a folder: itself; a file: its own). */
  const folderFor = (entry?: { path: string; dir: boolean }) => (!entry ? '' : entry.dir ? entry.path : parentOf(entry.path))

  const startNew = (folder: string, dir: boolean) => {
    reveal(folder)
    setEditing({ kind: 'new', folder, dir })
  }
  /** Copied or cut in the tree: kept here, and its path put on the system's clipboard (so a later copy elsewhere wins). */
  const take = (entry: { path: string }, cut: boolean) => {
    setClip({ path: entry.path, cut })
    void api.copy(entry.path)
  }
  /**
   * A paste into `into`, with the system clipboard's files and text: those
   * files (a screenshot, files copied in a file manager) unless the text is
   * still the path the tree took (its copy is the latest); else what the
   * tree took.
   */
  const paste = async (into: string, files: File[], text: string) => {
    const taken = clip()
    if (files.length && !(taken && text === taken.path)) return addFiles(into, files)
    if (!taken) return
    if (!taken.cut) return void (await run({ op: 'copy', from: taken.path, into }))
    if (parentOf(taken.path) === into) return
    await run({ op: 'move', from: taken.path, to: join(into, baseName(taken.path)) })
  }
  /**
   * Files from outside (pasted, dropped), each new in `into`. Those on this
   * machine (from a file manager) are read from there, folders whole;
   * others (a screenshot) from their bytes. A pasted image with no name of
   * its own is named by its date and opened as a name field, to rename it.
   */
  const addFiles = async (into: string, files: File[]) => {
    setDropTarget(undefined)
    const paths = files.map((file) => api.pathOf(file))
    if (paths.length && paths.every(Boolean)) {
      const limit = props.warnOver
      if (limit !== undefined && (await api.sizeUpTo(paths, limit).catch(() => 0)) > limit) return void setAsking({ into, paths })
      return bring(into, paths)
    }
    const screenshot = files.length === 1 && files[0]!.type.startsWith('image/') && (!files[0]!.name || files[0]!.name === 'image.png')
    for (const file of files) {
      const data = await base64(file).catch(() => undefined)
      if (data === undefined) return void setFailure(`${file.name}: could not be read`)
      const made = await run({ op: 'add', into, name: screenshot ? pastedName(file.type) : file.name, data })
      if (!made) return
      reveal(into)
      setSelected({ path: made, dir: false })
      if (screenshot) setEditing({ kind: 'rename', path: made, dir: false })
    }
  }
  /** A copy in from outside under way: what, and how big (once counted), shown above the tree. */
  const [copying, setCopying] = createSignal<{ what: string; size?: number }>()
  /** Copied in from this machine, by path (folders whole). */
  const bring = async (into: string, paths: string[]) => {
    setFailure(undefined)
    const names = paths.map(baseName)
    const what = names.length === 1 ? `“${names[0]}”` : `${names.length} items`
    setCopying({ what })
    // Its size, counted beside the copy (up to 1 TB: the count stops there).
    void api.sizeUpTo(paths, 1024 ** 4).then(
      (size) => copying()?.what === what && setCopying({ what, size }),
      () => {},
    )
    try {
      const made = await api.bring(props.project, into, paths)
      props.onChanged({})
      reveal(into)
      const last = made.at(-1)
      if (last) setSelected(last)
    } catch (error) {
      setFailure(errorText(error))
    } finally {
      setCopying(undefined)
    }
  }
  /** A copy in from outside over the setting's size, waiting for a yes. */
  const [asking, setAsking] = createSignal<{ into: string; paths: string[] }>()
  /** A drop: moved into `into`, or copied (Ctrl held). */
  const drop = async (into: string, copy: boolean) => {
    const from = dragging()
    setDragging(undefined)
    setDropTarget(undefined)
    if (!from || within(into, from)) return
    if (copy) await run({ op: 'copy', from, into })
    else if (parentOf(from) !== into) await run({ op: 'move', from, to: join(into, baseName(from)) })
  }
  /** The name field's answer: a new entry made (a file opened), or a rename. */
  const named = async (name: string | undefined) => {
    const now = editing()
    setEditing(undefined)
    name = name?.trim()
    if (!now || !name) return
    if (name.includes('/') || name === '.' || name === '..') return void setFailure(`Not a name: ${name}`)
    if (now.kind === 'rename') {
      if (name === baseName(now.path)) return
      const made = await run({ op: 'move', from: now.path, to: join(parentOf(now.path), name) })
      if (made) setSelected({ path: made, dir: now.dir })
      return
    }
    const made = await run({ op: 'create', path: join(now.folder, name), dir: now.dir })
    if (!made) return
    setSelected({ path: made, dir: now.dir })
    if (!now.dir) props.onOpen(made, true)
  }
  const copyPath = (path: string, absolute: boolean) => {
    const text = absolute ? (path ? `${props.root.replace(/\/$/, '')}/${path}` : props.root) : path
    void api.copy(text)
  }

  /** The menu's rows for what was right-clicked. */
  const menuItems = (at: Menu): (MenuItem | 'line')[] => {
    const creating: MenuItem[] = [
      { label: 'New file…', act: 'new-file' },
      { label: 'New folder…', act: 'new-folder' },
    ]
    if (at.path === undefined) return [...creating, 'line', { label: 'Paste', hint: 'Ctrl+V', act: 'paste' }]
    return [
      ...creating,
      'line',
      { label: 'Cut', hint: 'Ctrl+X', act: 'cut' },
      { label: 'Copy', hint: 'Ctrl+C', act: 'copy' },
      { label: 'Paste', hint: 'Ctrl+V', act: 'paste' },
      { label: 'Duplicate', act: 'duplicate' },
      'line',
      { label: 'Copy path', act: 'copy-path' },
      { label: 'Copy relative path', act: 'copy-relative' },
      'line',
      { label: 'Rename…', hint: 'F2', act: 'rename' },
      at.confirming
        ? { label: 'Delete for good?', danger: true, focus: true, act: 'delete' }
        : { label: 'Delete', hint: 'Delete', danger: true, act: 'delete' },
    ]
  }
  /** A delete for good asks once more (unless the setting says not to); to the trash, never. */
  const asks = () => !props.trash && props.confirmPermanent
  const remove = (path: string) => void run({ op: 'delete', path, trash: props.trash })
  /** A menu row chosen: the menu closes (but for a first click on a delete that asks once more). */
  const act = (action: Action) => {
    const at = menu()
    if (!at) return
    if (action === 'delete' && !at.confirming && asks()) return setMenu({ ...at, confirming: true })
    setMenu(undefined)
    const entry = at.path === undefined ? undefined : { path: at.path, dir: at.dir }
    const folder = folderFor(entry)
    if (action === 'new-file' || action === 'new-folder') return startNew(folder, action === 'new-folder')
    // The browser's own paste: the focus is back on the row, the paste event comes to `onClipboard`.
    if (action === 'paste') return void api.paste()
    if (!entry) return
    if (action === 'cut' || action === 'copy') take(entry, action === 'cut')
    else if (action === 'duplicate') void run({ op: 'copy', from: entry.path, into: parentOf(entry.path) })
    else if (action === 'copy-path' || action === 'copy-relative') copyPath(entry.path, action === 'copy-path')
    else if (action === 'rename') setEditing({ kind: 'rename', ...entry })
    else if (action === 'delete') remove(entry.path)
  }

  /**
   * The tree is where the keys go while it was the last place clicked (or
   * focused), wherever the focus is now (a row, or nothing: the page's
   * body), unless a field has it.
   */
  let panel!: HTMLDivElement
  const [active, setActive] = createSignal(false)
  const editable = (target: EventTarget | null) =>
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable)
  const ours = (event: Event) => !editable(event.target) && (active() || panel.contains(event.target as Node))

  /**
   * Ctrl+C / X / V on the tree, as the clipboard's events (whatever sent
   * them: the keys, the window's Edit menu, the tree's own menu). A copy
   * puts the entry's relative path on the system's clipboard too.
   */
  const onClipboard = (event: ClipboardEvent) => {
    if (!ours(event)) return
    const entry = selected()
    if (event.type === 'paste') {
      event.preventDefault()
      const data = event.clipboardData
      return void paste(folderFor(entry), [...(data?.files ?? [])], data?.getData('text/plain') ?? '')
    }
    if (!entry) return
    event.preventDefault()
    event.clipboardData?.setData('text/plain', entry.path)
    setClip({ path: entry.path, cut: event.type === 'cut' })
  }
  onMount(() => {
    const down = (event: PointerEvent) => setActive(panel.contains(event.target as Node))
    const focus = (event: FocusEvent) => {
      if (event.target instanceof Node && event.target !== document.body) setActive(panel.contains(event.target))
    }
    // Ctrl+V: the browser's own paste, sent from here, so it comes whatever the focus (a key on
    // nothing editable may paste nothing).
    const key = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'v' || !ours(event)) return
      event.preventDefault()
      void api.paste()
    }
    const clipboard = ['copy', 'cut', 'paste'] as const
    document.addEventListener('pointerdown', down, true)
    document.addEventListener('focusin', focus)
    document.addEventListener('keydown', key)
    for (const type of clipboard) document.addEventListener(type, onClipboard)
    onCleanup(() => {
      document.removeEventListener('pointerdown', down, true)
      document.removeEventListener('focusin', focus)
      document.removeEventListener('keydown', key)
      for (const type of clipboard) document.removeEventListener(type, onClipboard)
    })
  })

  /** Keys on the tree: F2, Delete, on the entry selected (Ctrl+C / X / V: `onClipboard`, on the document). */
  const onKey = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLInputElement) return
    const entry = selected()
    let done = true
    if (entry && event.key === 'F2') setEditing({ kind: 'rename', path: entry.path, dir: entry.dir })
    else if (entry && event.key === 'Delete' && !asks()) remove(entry.path)
    else if (entry && event.key === 'Delete') {
      const row = (event.target as HTMLElement).getBoundingClientRect()
      setMenu({ x: row.left + 24, y: row.bottom, path: entry.path, dir: entry.dir, confirming: true })
    } else done = false
    if (done) event.preventDefault()
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col" ref={panel}>
      <Show when={git()}>{(state) => <RepoLine state={state()} onRefresh={again} />}</Show>
      <Show when={copying()}>
        {(now) => (
          <div class="flex shrink-0 items-center gap-2 px-3 py-1 text-small text-muted" role="status">
            <span class="size-1.5 shrink-0 animate-pulse rounded-full bg-running" />
            <span class="min-w-0 truncate">
              Copying {now().what}
              {now().size !== undefined && now().size! >= 1024 ** 2 ? ` (${sizeText(now().size!)})` : ''}…
            </span>
          </div>
        )}
      </Show>
      <Show when={failure()}>
        {(text) => (
          <div class="flex shrink-0 items-start gap-1.5 px-3 py-1 text-small text-failed" role="alert">
            <span class="min-w-0 flex-1 break-words">{text()}</span>
            <button type="button" class="shrink-0 text-muted hover:text-text" aria-label="Dismiss" onClick={() => setFailure(undefined)}>
              <X size={12} />
            </button>
          </div>
        )}
      </Show>
      <div
        class={`min-h-0 flex-1 overflow-auto pb-4 ${dropTarget() === '' ? 'bg-raised' : ''}`}
        role="tree"
        aria-label="Files"
        tabIndex={-1}
        onKeyDown={onKey}
        // A click on the empty area: no entry selected (a paste or a new entry goes in the project).
        onPointerDown={(event) => {
          if (!(event.target as HTMLElement).closest('[role=treeitem]')) setSelected(undefined)
        }}
        onContextMenu={(event) => {
          event.preventDefault()
          event.currentTarget.focus()
          setMenu({ x: event.clientX, y: event.clientY, dir: true })
        }}
        onDragOver={(event) => {
          if (!dragging() && !outside(event)) return
          event.preventDefault()
          if (event.dataTransfer) event.dataTransfer.dropEffect = event.ctrlKey || outside(event) ? 'copy' : 'move'
          setDropTarget('')
        }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget(undefined)
        }}
        onDrop={(event) => {
          if (outside(event)) {
            event.preventDefault()
            return void addFiles('', [...event.dataTransfer!.files])
          }
          if (!dragging()) return
          event.preventDefault()
          void drop('', event.ctrlKey)
        }}
      >
        <Branch folder="" depth={0} />
      </div>
      <Show when={asking()}>
        {(ask) => (
          <BigCopy
            names={ask().paths.map(baseName)}
            into={ask().into || baseName(props.root) || 'the project'}
            over={props.warnOver ?? 0}
            onAnswer={(yes) => {
              const { into, paths } = ask()
              setAsking(undefined)
              if (yes) void bring(into, paths)
            }}
          />
        )}
      </Show>
      <Show when={menu()}>{(at) => <ContextMenu x={at().x} y={at().y} items={menuItems(at())} onAct={act} onClose={() => setMenu(undefined)} />}</Show>
    </div>
  )

  function Branch(inner: { folder: string; depth: number }) {
    const entries = () => tree.folders[inner.folder]
    const adding = () => {
      const now = editing()
      return now?.kind === 'new' && now.folder === inner.folder ? now : undefined
    }
    return (
      <>
        {/* Keyed: the field reads a plain value, never the accessor, which throws once
            its Enter has ended the editing and the field is going. */}
        <Show when={adding()} keyed>
          {(now) => <NameField depth={inner.depth} dir={now.dir} value="" onDone={(name) => void named(name)} />}
        </Show>
        {/* Read: the root in the panel's middle; a folder opened, a spinner on its first line. */}
        <Show
          when={entries()}
          fallback={
            inner.depth ? (
              <Hint depth={inner.depth}>
                <LoaderCircle size={12} class="inline animate-spin align-[-2px]" aria-label="Reading" />
              </Hint>
            ) : (
              <Loading class="h-48" />
            )
          }
        >
          {(listed) => (
            <Show when={Array.isArray(listed())} fallback={<Hint depth={inner.depth}>{(listed() as Error).message}</Hint>}>
              <Show when={(listed() as DirEntry[]).length || inner.depth || adding()} fallback={<Hint depth={0}>Empty folder.</Hint>}>
                <For each={listed() as DirEntry[]}>{(entry) => <Row entry={entry} folder={inner.folder} depth={inner.depth} />}</For>
              </Show>
            </Show>
          )}
        </Show>
      </>
    )
  }

  function Row(inner: { entry: DirEntry; folder: string; depth: number }) {
    // Reconciled entries keep their row; its name and kind can still change underneath it.
    const entry = () => inner.entry
    const path = () => join(inner.folder, entry().name)
    const status = () => changed().get(path())
    const dim = () => ignored(path(), entry().dir)
    const color = () =>
      status() ? GIT_MARKS[status()!].color : entry().dir && changedFolders().has(path()) ? 'text-attention' : dim() ? 'text-muted opacity-60' : ''
    const renaming = () => {
      const now = editing()
      return now?.kind === 'rename' && now.path === path()
    }
    /** The folder a drop on this row lands in. */
    const target = () => (entry().dir ? path() : inner.folder)
    /** A folder hovered while dragging opens after a moment. */
    let opening: ReturnType<typeof setTimeout> | undefined
    onCleanup(() => clearTimeout(opening))
    const background = () => {
      const into = dropTarget()
      if (into && within(path(), into)) return 'bg-raised'
      return props.current === path() ? 'bg-hover text-bright' : 'text-text hover:bg-raised'
    }
    const cut = () => clip()?.cut && within(path(), clip()!.path)

    return (
      <>
        <Show
          when={!renaming()}
          fallback={<NameField depth={inner.depth} dir={entry().dir} value={entry().name} onDone={(name) => void named(name)} />}
        >
          <button
            type="button"
            role="treeitem"
            aria-expanded={entry().dir ? !!tree.open[path()] : undefined}
            aria-selected={props.current === path()}
            class={`flex h-6 w-full items-center gap-1.5 pr-2 text-left ${background()} ${cut() ? 'opacity-50' : ''}`}
            ref={(element) => element.style.setProperty('padding-left', `${8 + inner.depth * 12}px`)}
            title={path()}
            draggable="true"
            onFocus={() => setSelected({ path: path(), dir: entry().dir })}
            onDragStart={(event) => {
              event.dataTransfer?.setData(PATH_DRAG, entry().dir ? `${path()}/` : path())
              if (!entry().dir) event.dataTransfer?.setData(FILE_DRAG, path())
              event.dataTransfer?.setData(TREE_DRAG, path())
              event.dataTransfer?.setData('text/plain', path())
              if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copyMove'
              setDragging(path())
            }}
            onDragEnd={() => {
              setDragging(undefined)
              setDropTarget(undefined)
            }}
            onDragOver={(event) => {
              const from = dragging()
              if (!from && !outside(event)) return
              event.stopPropagation()
              // Never into itself or one of its own folders.
              if (from && within(target(), from)) return setDropTarget(undefined)
              event.preventDefault()
              if (event.dataTransfer) event.dataTransfer.dropEffect = event.ctrlKey || !from ? 'copy' : 'move'
              setDropTarget(target())
              if (entry().dir && !tree.open[path()] && opening === undefined) opening = setTimeout(() => reveal(path()), 600)
            }}
            onDragLeave={() => {
              clearTimeout(opening)
              opening = undefined
            }}
            onDrop={(event) => {
              if (outside(event)) {
                event.preventDefault()
                event.stopPropagation()
                return void addFiles(target(), [...event.dataTransfer!.files])
              }
              if (!dragging()) return
              event.preventDefault()
              event.stopPropagation()
              void drop(target(), event.ctrlKey)
            }}
            onContextMenu={(event) => {
              event.preventDefault()
              event.stopPropagation()
              event.currentTarget.focus()
              setSelected({ path: path(), dir: entry().dir })
              setMenu({ x: event.clientX, y: event.clientY, path: path(), dir: entry().dir })
            }}
            onClick={() => (entry().dir ? toggle(path()) : props.onOpen(path()))}
            onDblClick={() => !entry().dir && props.onOpen(path(), true)}
          >
            <span class="flex w-3 shrink-0 justify-center text-muted">
              <Show when={entry().dir}>{tree.open[path()] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</Show>
            </span>
            <span class={`shrink-0 ${color() || 'text-muted'}`}>
              {entry().dir ? tree.open[path()] ? <FolderOpen size={14} /> : <Folder size={14} /> : fileShape(entry().name) === 'image' ? <FileImage size={14} /> : <FileText size={14} />}
            </span>
            <span class={`min-w-0 flex-1 truncate ${color()}`}>{entry().name}</span>
            <Show when={status()}>
              {(letter) => (
                <span class={`shrink-0 font-mono text-small ${GIT_MARKS[letter()].color}`} title={GIT_MARKS[letter()].title}>
                  {gitLetter(letter())}
                </span>
              )}
            </Show>
          </button>
        </Show>
        <Show when={entry().dir && tree.open[path()]}>
          <Branch folder={path()} depth={inner.depth + 1} />
        </Show>
      </>
    )
  }
}

/** Asks before a big copy in from outside: Enter copies, Escape or a click beside doesn't. */
function BigCopy(props: { names: string[]; into: string; over: number; onAnswer: (yes: boolean) => void }) {
  const what = () => (props.names.length === 1 ? `“${props.names[0]}”` : `${props.names.length} items`)
  let yes!: HTMLButtonElement
  onMount(() => yes.focus())
  return (
    <Modal role="alertdialog" labelledby="big-copy" class="w-[420px] gap-4" onClose={() => props.onAnswer(false)}>
      <p id="big-copy" class="text-text">
        {what()} is over {sizeText(props.over)}. Copy into <span class="font-mono text-label text-bright">{props.into}</span>?
      </p>
      <div class="flex justify-end gap-2">
        <button type="button" class="button" onClick={() => props.onAnswer(false)}>
          Cancel
        </button>
        <button type="button" class="button-primary" ref={yes} onClick={() => props.onAnswer(true)}>
          Copy
        </button>
      </div>
    </Modal>
  )
}

/**
 * A name typed in the tree, in place of a row: Enter or leaving it keeps
 * it, Escape drops it. A rename selects the name without its extension.
 */
function NameField(props: { depth: number; dir: boolean; value: string; onDone: (name: string | undefined) => void }) {
  const dot = () => (props.dir ? -1 : props.value.lastIndexOf('.'))
  return (
    <div class="flex h-6 w-full items-center gap-1.5 pr-2" ref={(element) => element.style.setProperty('padding-left', `${8 + props.depth * 12}px`)}>
      <span class="w-3 shrink-0" />
      <span class="shrink-0 text-muted">{props.dir ? <Folder size={14} /> : <FileText size={14} />}</span>
      <NameInput
        class="field h-5 min-w-0 flex-1 py-0"
        value={props.value}
        label={props.value ? `New name for ${props.value}` : props.dir ? 'New folder name' : 'New file name'}
        selectTo={dot() > 0 ? dot() : undefined}
        onDone={(name) => props.onDone(name)}
      />
    </div>
  )
}

type Action = 'new-file' | 'new-folder' | 'cut' | 'copy' | 'paste' | 'duplicate' | 'copy-path' | 'copy-relative' | 'rename' | 'delete'
type MenuItem = Item<Action>

function Hint(props: { depth: number; children: JSX.Element }) {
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
