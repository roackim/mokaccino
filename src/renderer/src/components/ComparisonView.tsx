import { ArrowLeftRight, ChevronDown, ChevronRight } from 'lucide-solid'
import { createEffect, createMemo, createResource, createSignal, For, Match, on, onCleanup, onMount, Show, Switch, type JSX } from 'solid-js'
import { projectKey, WORKTREE, type ChangedFile, type CommitInfo, type Project } from '../../../shared'
import { dragFrom } from '../drag'
import { ago } from '../format'
import { persistedNumber } from '../persisted'
import { errorText } from '../notices'
import { api } from '../api'
import { commits, comparisons, diffs, fixedRev, keptRead } from '../git-cache'
import { BIG, readCommit, readDiff, type Sides } from '../git-reads'
import { knownParents } from '../known-commits'
import type { Tab } from '../layout'
import { baseName, diffRows } from '../views'
import { CodeDiff } from './DiffViews'
import { Loading } from './ui/Loading'
import { shortHash } from './HistoryPanel'

/** The files' list beside the diff: its width, kept across tabs and runs, and its bounds. */
const listWidth = persistedNumber('comparison-list-width', 260)
const MIN_LIST = 140
const MAX_LIST = 640

const STATUS: Record<ChangedFile['status'], { color: string; title: string }> = {
  A: { color: 'text-done', title: 'Added' },
  D: { color: 'text-failed', title: 'Deleted' },
  M: { color: 'text-attention', title: 'Modified' },
  R: { color: 'text-attention', title: 'Renamed' },
  C: { color: 'text-done', title: 'Copied' },
  T: { color: 'text-attention', title: 'Type changed' },
}

/**
 * Two states of the project and the diff between them
 * (FOUNDATIONAL_DECISIONS.md, 2026-12-12): a commit against its first
 * parent, the uncommitted changes, or two commits, `base` the reference.
 * The files changed in a list, the one picked drawn under it.
 */
export function ComparisonView(props: {
  project: Project
  tab: Extract<Tab, { kind: 'commit' | 'compare' }>
  /** Goes up: read again. */
  refresh: number
  /** A file picked in the list (the tab is used: kept). */
  onPick: (path: string) => void
  /** Swaps the reference and the compared. */
  onSwap: () => void
}) {
  // A commit's message, and its parent: the side it is compared with (kept by hash: seen again, at once).
  // eslint-disable-next-line solid/reactivity -- keptRead tracks it: a resource's source
  const info = keptRead(commits, () => {
    const tab = props.tab
    if (tab.kind !== 'commit' || tab.hash === WORKTREE) return false
    const project = props.project
    return { key: `${projectKey(project)}\0${tab.hash}`, read: () => api.commit(project, tab.hash), fixed: fixedRev(tab.hash) }
  })
  const [infos] = createResource(
    () => props.tab.kind === 'compare' && { project: props.project, base: props.tab.base, compared: props.tab.compared },
    async ({ project, base, compared }) => Promise.all([readCommit(project, base), readCommit(project, compared)]),
  )
  const sides = createMemo<Sides | undefined>(() => {
    const tab = props.tab
    if (tab.kind === 'compare') return { base: tab.base, compared: tab.compared }
    if (tab.hash === WORKTREE) return { base: 'HEAD', compared: WORKTREE }
    const commit = info()
    if (commit) return { base: commit.parents[0] ?? null, compared: commit.hash }
    // Listed by the History panel: its parent known, no need to wait for its details.
    const parents = knownParents.get(`${projectKey(props.project)}\0${tab.hash}`)
    return parents ? { base: parents[0] ?? null, compared: tab.hash } : undefined
    // The same sides from the details as from the list: nothing read again.
  }, undefined, { equals: (a, b) => a?.base === b?.base && a?.compared === b?.compared })
  // The files changed: kept (two commits: never read again; the files on disk: shown while read again).
  // eslint-disable-next-line solid/reactivity -- keptRead tracks it: a resource's source
  const files = keptRead(comparisons, () => {
    const now = sides()
    if (!now) return false
    const project = props.project
    const { base, compared } = now
    return {
      key: `${projectKey(project)}\0${base}\0${compared}`,
      read: () => api.comparison(project, base, compared),
      fixed: fixedRev(base) && fixedRev(compared),
      again: props.refresh,
    }
  })
  const picked = createMemo(() => {
    const all = files() ?? []
    return all.find((file) => file.path === props.tab.path) ?? all[0]
  })
  const totals = createMemo(() => (files() ?? []).reduce((sum, file) => ({ added: sum.added + file.added, removed: sum.removed + file.removed }), { added: 0, removed: 0 }))
  let list!: HTMLDivElement

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const all = files() ?? []
    const at = all.findIndex((file) => file === picked())
    const next = all[Math.min(all.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]
    if (!next) return
    props.onPick(next.path)
    list.querySelector(`[data-path="${CSS.escape(next.path)}"]`)?.scrollIntoView({ block: 'nearest' })
  }

  return (
    <div class="tab-view flex min-h-0 flex-1 flex-col">
      <div class="shrink-0 border-b border-line px-4 py-1.5 text-ui">
        <Switch>
          <Match when={props.tab.kind === 'compare' && props.tab}>
            {(tab) => (
              <div class="flex min-w-0 items-center gap-2">
                <Side hash={tab().base} info={infos()?.[0]} label="base" />
                <button
                  type="button"
                  class="flex h-6 w-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
                  title="Swap the reference and the compared"
                  aria-label="Swap the reference and the compared"
                  onClick={() => props.onSwap()}
                >
                  <ArrowLeftRight size={13} />
                </button>
                <Side hash={tab().compared} info={infos()?.[1]} label="compared" />
              </div>
            )}
          </Match>
          <Match when={props.tab.kind === 'commit' && props.tab.hash === WORKTREE}>
            <div class="text-text">Uncommitted changes</div>
          </Match>
          <Match when={info()}>{(commit) => <CommitLine commit={commit()} />}</Match>
          <Match when={info.error() as Error | undefined}>{(error) => <div class="text-failed">Cannot read it: {errorText(error())}</div>}</Match>
        </Switch>
      </div>
      <Switch>
        <Match when={files.error() as Error | undefined}>{(error) => <Note>Cannot compare: {errorText(error())}</Note>}</Match>
        <Match when={files() === null}>
          <Note>No repository here, or not a commit.</Note>
        </Match>
        <Match when={files()?.length === 0}>
          <Note>No change.</Note>
        </Match>
        <Match when={files()}>
          {(all) => (
            <div class="flex min-h-0 flex-1">
              <div class="relative flex shrink-0 flex-col border-r border-line" ref={(element) => createEffect(() => element.style.setProperty('width', `${listWidth()}px`))}>
                <div class="flex h-7 shrink-0 items-center gap-1.5 border-b border-line px-3 text-small text-muted">
                  <span class="min-w-0 truncate">
                    {all().length} {all().length === 1 ? 'file' : 'files'}
                  </span>
                  <span class="font-mono text-done">+{totals().added}</span>
                  <span class="font-mono text-failed">−{totals().removed}</span>
                </div>
                <div
                  ref={list}
                  class="min-h-0 flex-1 overflow-auto py-0.5 outline-none"
                  role="listbox"
                  aria-label="Files changed"
                  tabIndex={0}
                  onKeyDown={onKey}
                >
                  <For each={all()}>
                    {(file) => <FileRow file={file} picked={file === picked()} onPick={() => props.onPick(file.path)} />}
                  </For>
                </div>
                <div
                  class="group/edge absolute top-0 -right-[3.5px] bottom-0 z-10 w-2 cursor-col-resize"
                  role="separator"
                  aria-orientation="vertical"
                  aria-label="Resize the files' list"
                  onPointerDown={(event) => {
                    const start = event.clientX
                    const from = listWidth()
                    dragFrom(event, (moved) => listWidth.set(Math.round(Math.min(MAX_LIST, Math.max(MIN_LIST, from + moved.clientX - start)))))
                  }}
                  onDblClick={() => listWidth.reset()}
                >
                  <div class="mx-auto h-full w-0.5 transition-colors duration-150 group-hover/edge:bg-accent group-hover/edge:delay-200 group-active/edge:bg-accent group-active/edge:delay-0" />
                </div>
              </div>
              {/* One diff, for the file picked: the last one stays (dimmed) while the next is read. */}
              <Show when={picked()}>
                {(file) => <FileDiff project={props.project} sides={sides()!} file={file()} refresh={props.refresh} />}
              </Show>
            </div>
          )}
        </Match>
        <Match when={true}>
          <Loading label="Reading the changes" class="min-h-0" />
        </Match>
      </Switch>
    </div>
  )
}

/**
 * A commit's header: its subject, hash (a click copies it), author and age.
 * Folded: the subject on one line (cut with "…"), no body; the chevron (or
 * the subject) unfolds both. Folded again for each commit.
 */
function CommitLine(props: { commit: CommitInfo }) {
  const [open, setOpen] = createSignal(false)
  // The subject longer than its line (folded): there is more to unfold.
  const [cut, setCut] = createSignal(false)
  let subject: HTMLSpanElement | undefined
  // Measured folded only: unfolded it wraps, and is never wider than its line.
  const measure = () => subject && !open() && setCut(subject.scrollWidth > subject.clientWidth + 1)
  onMount(() => {
    const observer = new ResizeObserver(measure)
    observer.observe(subject!)
    onCleanup(() => observer.disconnect())
  })
  createEffect(
    on(
      () => props.commit.hash,
      () => {
        setOpen(false)
        queueMicrotask(measure)
      },
    ),
  )
  const more = () => !!props.commit.body || cut()
  const toggle = () => more() && setOpen(!open())
  return (
    <div class="flex min-w-0 flex-col gap-1">
      <div class="flex min-w-0 items-baseline gap-1">
        <Show when={more()} fallback={<span class="w-4 shrink-0" />}>
          <button
            type="button"
            class="mt-1 flex size-4 shrink-0 items-center justify-center self-start rounded-ui text-muted hover:bg-hover hover:text-text"
            aria-label={open() ? 'Fold the message' : 'The whole message'}
            aria-expanded={open()}
            onClick={toggle}
          >
            {open() ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
        </Show>
        <span
          ref={subject}
          class={`min-w-0 flex-1 text-bright ${open() ? '[overflow-wrap:anywhere]' : 'truncate'} ${more() ? 'cursor-pointer' : ''}`}
          onClick={toggle}
        >
          {props.commit.subject}
        </span>
        <span class="flex shrink-0 items-baseline gap-1 text-small text-muted">
          <button type="button" class="font-mono hover:text-text" title="Copy the hash" onClick={() => void api.copy(props.commit.hash)}>
            {shortHash(props.commit.hash)}
          </button>
          · {props.commit.author} · {ago(new Date(props.commit.time * 1000).toISOString())}
        </span>
      </div>
      <Show when={open() && props.commit.body}>
        <div class="max-h-[40vh] overflow-y-auto pl-5 text-small whitespace-pre-wrap text-text/80">{props.commit.body}</div>
      </Show>
    </div>
  )
}

/** One side of a comparison: its role, its short hash and subject. */
function Side(props: { hash: string; info?: CommitInfo | null; label: string }) {
  return (
    <span class="flex min-w-0 flex-1 items-center gap-1.5" title={props.info ? `${props.info.hash}\n${props.info.subject}` : props.hash}>
      <span class="shrink-0 text-small text-muted">{props.label}</span>
      <span class="shrink-0 font-mono text-small text-text">{shortHash(props.hash)}</span>
      <span class="min-w-0 truncate text-muted">{props.info?.subject ?? ''}</span>
    </span>
  )
}

function FileRow(props: { file: ChangedFile; picked: boolean; onPick: () => void }) {
  const folder = () => props.file.path.slice(0, Math.max(0, props.file.path.lastIndexOf('/')))
  const mark = () => STATUS[props.file.status]
  return (
    <div
      class={`flex h-6 cursor-default items-center gap-1.5 px-3 ${props.picked ? 'bg-hover text-bright' : 'text-text hover:bg-raised'}`}
      role="option"
      aria-selected={props.picked}
      data-path={props.file.path}
      title={props.file.from ? `${props.file.from} → ${props.file.path}` : props.file.path}
      onClick={() => props.onPick()}
    >
      <span class={`w-3 shrink-0 font-mono text-small ${mark().color}`} title={mark().title}>
        {props.file.status}
      </span>
      <span class="max-w-full min-w-0 shrink truncate">{baseName(props.file.path)}</span>
      <span class="min-w-0 flex-1 truncate text-small text-muted">{props.file.from ? `${props.file.from} → ${folder()}` : folder()}</span>
      <Show
        when={!props.file.binary}
        fallback={<span class="shrink-0 text-small text-muted">binary</span>}
      >
        <Show when={!props.file.untracked} fallback={<span class="shrink-0 text-small text-muted">new</span>}>
          <span class="shrink-0 font-mono text-small text-done">+{props.file.added}</span>
          <span class="shrink-0 font-mono text-small text-failed">−{props.file.removed}</span>
        </Show>
      </Show>
    </div>
  )
}

/** The diff of the file picked: git's, or a new file whole; a big one only when asked. */
function FileDiff(props: { project: Project; sides: Sides; file: ChangedFile; refresh: number }) {
  const [anyway, setAnyway] = createSignal(false)
  // Another file or comparison: a big one is asked again.
  createEffect(on(() => [props.file.path, props.sides.base, props.sides.compared], () => setAnyway(false), { defer: true }))
  const large = () => props.file.added + props.file.removed > BIG
  // Kept: between two commits never read again; against the files on disk, shown while read again.
  // eslint-disable-next-line solid/reactivity -- keptRead tracks it: a resource's source
  const diff = keptRead(diffs, () => {
    if (props.file.binary || (large() && !anyway())) return false
    const project = props.project
    const { base, compared } = props.sides
    const file = props.file
    return {
      key: `${projectKey(project)}\0${base}\0${compared}\0${file.from ?? ''}\0${file.path}`,
      read: () => readDiff(project, { base, compared }, file),
      fixed: !file.untracked && fixedRev(base) && fixedRev(compared),
      again: props.refresh,
    }
  })
  // None kept for this file yet: the last one shown stays, dimmed, while it is read (arrows through files flash nothing).
  let last: string | undefined
  const text = createMemo(() => {
    const now = diff()
    if (now !== undefined) last = now
    return now ?? (diff.reading() ? last : undefined)
  })
  const big = () => {
    const loaded = diff()
    return !anyway() && (large() || (loaded !== undefined && overBig(loaded)))
  }
  const stale = () => diff() === undefined && text() !== undefined
  return (
    <div
      class="min-h-0 flex-1 overflow-auto transition-opacity duration-100"
      classList={{ 'opacity-50': stale() }}
      aria-busy={diff.reading()}
      // Another file's diff: from its top.
      ref={(element) => createEffect(on(diff, () => element.scrollTo(0, 0), { defer: true }))}
    >
      <Switch>
        <Match when={props.file.binary}>
          <Note>A binary file: not drawn.</Note>
        </Match>
        <Match when={big()}>
          <div class="flex items-center gap-3 p-4 text-label text-muted">
            This diff is large: a generated file, perhaps.
            <button type="button" class="button h-7" onClick={() => setAnyway(true)}>
              Show anyway
            </button>
          </div>
        </Match>
        <Match when={diff.error() as Error | undefined}>{(error) => <Note>Cannot read it: {errorText(error())}</Note>}</Match>
        <Match when={text() === undefined}>
          <Loading label="Reading the diff" />
        </Match>
        <Match when={text() === ''}>
          <Note>{props.file.status === 'R' ? 'Renamed, its content unchanged.' : 'Nothing to show.'}</Note>
        </Match>
        <Match when={text()}>{(shown) => <CodeDiff path={props.file.path} rows={diffRows(shown())} />}</Match>
      </Switch>
    </div>
  )
}

/** Whether `text` has more than BIG lines, without scanning past the limit. */
function overBig(text: string): boolean {
  let lines = 1
  for (let index = 0; index < text.length && lines <= BIG; index++) if (text[index] === '\n') lines++
  return lines > BIG
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}
