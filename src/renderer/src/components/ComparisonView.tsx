import { ArrowLeftRight, ChevronDown, ChevronRight } from 'lucide-solid'
import { createEffect, createMemo, createResource, createSignal, For, Match, on, Show, Switch, type JSX } from 'solid-js'
import { WORKTREE, type ChangedFile, type CommitInfo, type Project } from '../../../shared'
import { dragFrom } from '../drag'
import { ago } from '../format'
import { persistedNumber } from '../persisted'
import { errorText } from '../notices'
import { api } from '../api'
import { knownParents } from '../known-commits'
import type { Tab } from '../layout'
import { addedDiff, baseName, decodeText, diffRows } from '../views'
import { CodeDiff } from './DiffViews'
import { shortHash } from './HistoryPanel'

/** The files' list beside the diff: its width, kept across tabs and runs, and its bounds. */
const listWidth = persistedNumber('comparison-list-width', 260)
const MIN_LIST = 140
const MAX_LIST = 640

/** Lines changed past which a file's diff waits to be asked for (a generated file, most likely). */
const BIG = 5000

type Sides = { base: string | null; compared: string }

const STATUS: Record<ChangedFile['status'], { color: string; title: string }> = {
  A: { color: 'text-done', title: 'Added' },
  D: { color: 'text-failed', title: 'Deleted' },
  M: { color: 'text-attention', title: 'Modified' },
  R: { color: 'text-attention', title: 'Renamed' },
  C: { color: 'text-done', title: 'Copied' },
  T: { color: 'text-attention', title: 'Type changed' },
}

/** A file's whole text as a unified diff, every line removed (a new file, seen from the other side). */
function removedDiff(path: string, text: string): string {
  const lines = text.endsWith('\n') ? text.slice(0, -1).split('\n') : text.split('\n')
  return `--- a/${path}\n+++ /dev/null\n@@ -1,${lines.length} +0,0 @@\n${lines.map((line) => `-${line}`).join('\n')}\n`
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
  // A commit's message, and its parent: the side it is compared with.
  const [info] = createResource(
    () => props.tab.kind === 'commit' && props.tab.hash !== WORKTREE && { project: props.project, hash: props.tab.hash, refresh: props.refresh },
    ({ project, hash }) => api.commit(project, hash),
  )
  const [infos] = createResource(
    () => props.tab.kind === 'compare' && { project: props.project, base: props.tab.base, compared: props.tab.compared },
    async ({ project, base, compared }) => {
      const read = (hash: string) => (hash === WORKTREE ? Promise.resolve(null) : api.commit(project, hash).catch(() => null))
      return Promise.all([read(base), read(compared)])
    },
  )
  const sides = createMemo<Sides | undefined>(() => {
    const tab = props.tab
    if (tab.kind === 'compare') return { base: tab.base, compared: tab.compared }
    if (tab.hash === WORKTREE) return { base: 'HEAD', compared: WORKTREE }
    const commit = info()
    if (commit) return { base: commit.parents[0] ?? null, compared: commit.hash }
    // Listed by the History panel: its parent known, no need to wait for its details.
    const parents = knownParents.get(tab.hash)
    return parents ? { base: parents[0] ?? null, compared: tab.hash } : undefined
    // The same sides from the details as from the list: nothing read again.
  }, undefined, { equals: (a, b) => a?.base === b?.base && a?.compared === b?.compared })
  const [files] = createResource(
    () => sides() && { project: props.project, ...sides()!, refresh: props.refresh },
    ({ project, base, compared }) => api.comparison(project, base, compared),
  )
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
          <Match when={info.error as Error | undefined}>{(error) => <div class="text-failed">Cannot read it: {errorText(error())}</div>}</Match>
        </Switch>
      </div>
      <Switch>
        <Match when={files.error as Error | undefined}>{(error) => <Note>Cannot compare: {errorText(error())}</Note>}</Match>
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
          <Note>Reading…</Note>
        </Match>
      </Switch>
    </div>
  )
}

/** A commit's line: its subject, hash (a click copies it), author and age; the rest of its message unfolds. */
function CommitLine(props: { commit: CommitInfo }) {
  const [body, setBody] = createSignal(false)
  return (
    <>
      <div class="flex min-w-0 items-center gap-1.5">
        <Show when={props.commit.body}>
          <button
            type="button"
            class="flex h-5 w-5 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
            aria-label={body() ? 'Fold the message' : 'The whole message'}
            aria-expanded={body()}
            onClick={() => setBody(!body())}
          >
            {body() ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        </Show>
        <span class="min-w-0 truncate text-bright" title={props.commit.subject}>
          {props.commit.subject}
        </span>
        <span class="shrink-0 text-muted">·</span>
        <button
          type="button"
          class="shrink-0 font-mono text-small text-muted hover:text-text"
          title="Copy the hash"
          onClick={() => void api.copy(props.commit.hash)}
        >
          {shortHash(props.commit.hash)}
        </button>
        <span class="shrink-0 truncate text-small text-muted">
          · {props.commit.author} · {ago(new Date(props.commit.time * 1000).toISOString())}
        </span>
      </div>
      <Show when={body()}>
        <div class="mt-1 text-small whitespace-pre-wrap text-muted">{props.commit.body}</div>
      </Show>
    </>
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
  // Another file: a big one is asked again.
  createEffect(on(() => props.file.path, () => setAnyway(false), { defer: true }))
  const big = () => !anyway() && props.file.added + props.file.removed > BIG
  const [diff] = createResource(
    () => !props.file.binary && !big() && { project: props.project, sides: props.sides, file: props.file, refresh: props.refresh },
    async ({ project, sides, file }) => {
      if (file.untracked) {
        const read = await api.bytes(project, file.path)
        const text = read.data === undefined ? null : decodeText(read.data)
        if (text === null) return ''
        return sides.compared === WORKTREE ? addedDiff(file.path, text) : removedDiff(file.path, text)
      }
      return (await api.compared(project, sides.base, sides.compared, file.path, file.from)) ?? ''
    },
  )
  return (
    <div
      class="min-h-0 flex-1 overflow-auto transition-opacity duration-100"
      classList={{ 'opacity-50': diff.loading }}
      aria-busy={diff.loading}
      // Another file's diff: from its top.
      ref={(element) => createEffect(on(diff, () => element.scrollTo(0, 0), { defer: true }))}
    >
      <Switch>
        <Match when={props.file.binary}>
          <Note>A binary file: not drawn.</Note>
        </Match>
        <Match when={big()}>
          <div class="flex items-center gap-3 p-4 text-label text-muted">
            {props.file.added + props.file.removed} lines changed: a generated file, perhaps.
            <button type="button" class="button h-7" onClick={() => setAnyway(true)}>
              Show it
            </button>
          </div>
        </Match>
        <Match when={diff.error as Error | undefined}>{(error) => <Note>Cannot read it: {errorText(error())}</Note>}</Match>
        <Match when={diff.loading && !diff.latest}>
          <Note>Reading…</Note>
        </Match>
        <Match when={diff() === ''}>
          <Note>{props.file.status === 'R' ? 'Renamed, its content unchanged.' : 'Nothing to show.'}</Note>
        </Match>
        <Match when={diff()}>{(text) => <CodeDiff path={props.file.path} rows={diffRows(text())} />}</Match>
      </Switch>
    </div>
  )
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}
