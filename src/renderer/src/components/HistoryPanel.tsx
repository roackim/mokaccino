import { GitBranch, RefreshCw } from 'lucide-solid'
import { batch, createEffect, createMemo, createSignal, For, on, Show } from 'solid-js'
import { ACCENTS, projectKey, WORKTREE, type Commit, type Project } from '../../../shared'
import { layoutGraph, type GraphLine, type GraphRow } from '../../../shared/graph'
import { ago } from '../format'
import { errorText } from '../notices'
import { api } from '../api'
import { histories, keptRead, statuses } from '../git-cache'
import { readAhead } from '../git-reads'
import { knownParents } from '../known-commits'
import { ContextMenu } from './ContextMenu'
import { Loading } from './ui/Loading'

/** Commits a page of the history holds. */
const PAGE = 200
/** A row's height, and a lane's width, in px. */
const ROW = 24
const LANE = 12
/** The lanes' colors, in turn. */
const LANE_COLORS = [ACCENTS.blue, ACCENTS.orange, ACCENTS.green, ACCENTS.violet, ACCENTS.pink, ACCENTS.teal]
const laneColor = (color: number) => LANE_COLORS[color % LANE_COLORS.length]!

/** A commit's short name. */
export const shortHash = (hash: string): string => (hash === WORKTREE ? 'Uncommitted' : hash.slice(0, 7))

export interface HistoryPanelProps {
  /** The project on screen. */
  project: Project
  /** Goes up when the project may have changed (a turn ended): read again. */
  refresh: number
  /** The focused tab's sides: the commit it shows, or a comparison's two. */
  marks: { commit?: string; base?: string; compared?: string }
  /** Opens a commit (WORKTREE: the uncommitted changes): as a preview, or kept. */
  onOpen: (hash: string, keep: boolean) => void
  /** Compares `compared` with `base`, the reference. */
  onCompare: (base: string, compared: string) => void
}

/** A row of the panel: a commit, or the uncommitted changes above HEAD. */
type Line = { commit?: Commit; hash: string; graph: GraphRow }

/**
 * The project's history (FOUNDATIONAL_DECISIONS.md, 2026-12-12): the commit
 * graph with its lanes, newest first, a page at a time; the uncommitted
 * changes as a commit above HEAD. Read only: a click opens a commit, a
 * right-click compares it with the one open.
 */
export function HistoryPanel(props: HistoryPanelProps) {
  const [all, setAll] = createSignal(true)
  const [failed, setFailed] = createSignal<string>()
  const [commits, setCommits] = createSignal<Commit[]>([])
  const [more, setMore] = createSignal(false)
  const [loading, setLoading] = createSignal(false)
  let seq = 0
  /** No repository, or no commit yet. */
  const [none, setNone] = createSignal(false)
  // The project's status as last read (the count of the top row), then read again.
  // eslint-disable-next-line solid/reactivity -- keptRead tracks it: a resource's source
  const status = keptRead(statuses, () => {
    const project = props.project
    return { key: projectKey(project), read: () => api.git(project).catch(() => null) }
  })
  const uncommitted = () => status()?.files.length ?? 0
  const recount = status.refetch
  /** Where the history shown is kept: the project, all branches or HEAD's. */
  const keptKey = () => `${projectKey(props.project)}\0${all() ? 'all' : 'head'}`
  /** Reads the history again from its start (`reset`), or its next page. */
  const load = async (reset: boolean) => {
    if (loading() && !reset) return
    const id = ++seq
    setLoading(true)
    const project = props.project
    const wide = all()
    const from = reset ? 0 : commits().length
    try {
      const page = await api.history(project, from, PAGE, wide)
      if (id !== seq) return
      if (project !== props.project || wide !== all()) return
      for (const commit of page?.commits ?? []) knownParents.set(`${projectKey(project)}\0${commit.hash}`, commit.parents)
      batch(() => {
        setFailed(undefined)
        setNone(page === null)
        setCommits(reset ? (page?.commits ?? []) : [...commits(), ...(page?.commits ?? [])])
        setMore(!!page?.more)
      })
      histories.set(keptKey(), { commits: commits(), more: more(), none: none() })
    } catch (error) {
      if (id !== seq) return
      setFailed(errorText(error))
    } finally {
      if (id === seq) setLoading(false)
    }
  }
  // Another project, or the other branches' choice: what was shown last at once, then read again.
  createEffect(
    on([() => props.project, all], () => {
      const kept = histories.get(keptKey())
      batch(() => {
        setFailed(undefined)
        setCommits(kept?.commits ?? [])
        setMore(kept?.more ?? false)
        setNone(kept?.none ?? false)
      })
      void load(true)
    }),
  )
  createEffect(
    on(
      () => props.refresh,
      () => {
        void load(true)
        void recount()
      },
      { defer: true },
    ),
  )

  const lines = createMemo<Line[]>(() => {
    const head = commits().find((commit) => commit.head)?.hash
    const top = uncommitted() > 0 ? [{ hash: WORKTREE, parents: head ? [head] : [] }] : []
    const graph = layoutGraph([...top, ...commits()])
    return [...top.map((node, index) => ({ hash: node.hash, graph: graph[index]! })), ...commits().map((commit, index) => ({ commit, hash: commit.hash, graph: graph[index + top.length]! }))]
  })
  const width = createMemo(() => Math.max(1, ...lines().map((line) => line.graph.width)))

  /** The commit last opened here (or the focused tab's): the one "Compare with" names. */
  const [selected, setSelected] = createSignal<string>()
  createEffect(on(() => props.marks.commit, (commit) => commit && setSelected(commit)))
  const open = (hash: string, keep: boolean) => {
    setSelected(hash)
    props.onOpen(hash, keep)
  }
  // The commits next to the one open, read ahead: the arrows open them at once.
  createEffect(
    on(
      () => props.marks.commit,
      (hash) => {
        const all = lines()
        const at = hash ? all.findIndex((line) => line.hash === hash) : -1
        if (at < 0) return
        for (const line of [all[at + 1], all[at - 1]]) if (line?.commit) void readAhead(props.project, line.commit.hash, line.commit.parents[0] ?? null)
      },
    ),
  )
  const [menu, setMenu] = createSignal<{ x: number; y: number; hash: string }>()
  let list!: HTMLDivElement

  const onKey = (event: KeyboardEvent) => {
    const all = lines()
    const at = all.findIndex((line) => line.hash === selected())
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const next = all[Math.min(all.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]
      if (!next) return
      open(next.hash, false)
      list.querySelector(`[data-hash="${next.hash}"]`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Enter' && selected()) {
      event.preventDefault()
      open(selected()!, true)
    }
  }

  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex h-7 shrink-0 items-center gap-1 px-3 text-small text-muted">
        <span class="min-w-0 flex-1 truncate">{all() ? 'All branches' : 'This branch'}</span>
        <button
          type="button"
          class={`flex h-6 w-6 items-center justify-center rounded-ui hover:bg-hover hover:text-text ${all() ? '' : 'bg-hover text-text'}`}
          title={all() ? 'Show only the current branch' : 'Show every branch'}
          aria-label="Only the current branch"
          aria-pressed={!all()}
          onClick={() => setAll(!all())}
        >
          <GitBranch size={13} />
        </button>
        <button
          type="button"
          class="flex h-6 w-6 items-center justify-center rounded-ui hover:bg-hover hover:text-text"
          title="Read it again"
          aria-label="Read the history again"
          onClick={() => {
            void load(true)
            void recount()
          }}
        >
          <RefreshCw size={12} class={loading() ? 'animate-spin' : ''} />
        </button>
      </div>
      <div
        ref={list}
        class="min-h-0 flex-1 overflow-auto pb-4 outline-none"
        role="listbox"
        aria-label="History"
        tabIndex={0}
        onKeyDown={onKey}
        onScroll={(event) => {
          const box = event.currentTarget
          if (more() && box.scrollTop + box.clientHeight > box.scrollHeight - 20 * ROW) void load(false)
        }}
      >
        <Show when={!failed()} fallback={<Hint>{failed()}</Hint>}>
          <Show when={!none()} fallback={<Hint>Not a git repository, or no commit yet.</Hint>}>
            {/* Nothing read yet: a spinner in the list's middle (a history kept shows at once instead). */}
            <Show when={commits().length || !loading()} fallback={<Loading label="Reading the history" />}>
            <For each={lines()}>
              {(line) => (
                <Row
                  line={line}
                  uncommitted={uncommitted()}
                  width={width()}
                  selected={selected() === line.hash}
                  mark={props.marks.base === line.hash ? 'base' : props.marks.compared === line.hash ? 'compared' : undefined}
                  open={props.marks.commit === line.hash}
                  onClick={() => open(line.hash, false)}
                  onDblClick={() => open(line.hash, true)}
                  onMenu={(x, y) => setMenu({ x, y, hash: line.hash })}
                />
              )}
            </For>
            </Show>
          </Show>
        </Show>
      </div>
      <Show when={menu()}>
        {(at) => {
          const reference = () => selected()
          return (
            <ContextMenu
              x={at().x}
              y={at().y}
              items={[
                {
                  label: reference() && reference() !== at().hash ? `Compare with ${shortHash(reference()!)}` : 'Compare with… (open a commit first)',
                  act: 'compare' as const,
                  disabled: !reference() || reference() === at().hash,
                },
                { label: 'Copy the hash', act: 'copy' as const, disabled: at().hash === WORKTREE },
              ]}
              onAct={(act) => {
                const { hash } = at()
                setMenu(undefined)
                if (act === 'compare' && reference()) props.onCompare(reference()!, hash)
                else if (act === 'copy') void api.copy(hash)
              }}
              onClose={() => setMenu(undefined)}
            />
          )
        }}
      </Show>
    </div>
  )
}

function Row(props: {
  line: Line
  width: number
  selected: boolean
  /** How many files the uncommitted changes touch (their row says it). */
  uncommitted: number
  mark?: 'base' | 'compared'
  open: boolean
  onClick: () => void
  onDblClick: () => void
  onMenu: (x: number, y: number) => void
}) {
  const commit = () => props.line.commit
  const title = () => {
    const one = commit()
    if (!one) return 'The changes not committed yet'
    return `${one.hash.slice(0, 10)} · ${one.author} · ${new Date(one.time * 1000).toLocaleString()}\n${one.subject}`
  }
  return (
    <div
      class={`flex cursor-default items-center gap-1.5 pr-3 text-ui ${props.selected || props.open ? 'bg-hover text-bright' : 'text-text hover:bg-raised'}`}
      role="option"
      aria-selected={props.selected}
      data-hash={props.line.hash}
      title={title()}
      ref={(element) => element.style.setProperty('height', `${ROW}px`)}
      onClick={() => props.onClick()}
      onDblClick={() => props.onDblClick()}
      onContextMenu={(event) => {
        event.preventDefault()
        props.onMenu(event.clientX, event.clientY)
      }}
    >
      <Lanes row={props.line.graph} width={props.width} pending={!commit()} />
      <Show when={props.mark}>
        <span class="shrink-0 rounded-ui bg-accent/20 px-1 text-small text-accent">{props.mark}</span>
      </Show>
      <Show
        when={commit()}
        fallback={
          <>
            <span class="min-w-0 flex-1 truncate text-muted italic">Uncommitted changes</span>
            <span class="shrink-0 text-small text-muted tabular-nums" title={`${props.uncommitted} files changed`}>
              {props.uncommitted}
            </span>
          </>
        }
      >
        {(one) => (
          <>
            <For each={one().refs}>
              {(ref) => (
                <span
                  class={`max-w-28 shrink-0 truncate rounded-ui border px-1 text-small ${
                    ref.kind === 'branch' ? 'border-accent/50 text-text' : 'border-line text-muted'
                  } ${ref.kind === 'remote' ? 'italic' : ''}`}
                  title={ref.kind === 'tag' ? `Tag ${ref.name}` : ref.kind === 'remote' ? `Remote branch ${ref.name}` : `Branch ${ref.name}`}
                >
                  {ref.kind === 'tag' ? `# ${ref.name}` : ref.name}
                </span>
              )}
            </For>
            <span class={`min-w-0 flex-1 truncate ${one().head ? 'font-medium' : ''}`}>{one().subject}</span>
            <span class="shrink-0 text-small text-muted">{ago(new Date(one().time * 1000).toISOString())}</span>
          </>
        )}
      </Show>
    </div>
  )
}

/** A row's part of the graph: the lines through it and its commit's dot (the uncommitted one hollow, its line dashed). */
function Lanes(props: { row: GraphRow; width: number; pending: boolean }) {
  const x = (lane: number) => LANE / 2 + 2 + lane * LANE
  const half = ROW / 2
  const path = (line: GraphLine, top: boolean) => {
    const [y1, y2] = top ? [0, half] : [half, ROW]
    const [x1, x2] = [x(line.from), x(line.to)]
    return x1 === x2 ? `M ${x1} ${y1} V ${y2}` : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2}, ${x2} ${(y1 + y2) / 2}, ${x2} ${y2}`
  }
  const size = () => props.width * LANE + 4
  return (
    <svg class="shrink-0" width={size()} height={ROW} aria-hidden="true">
      <For each={props.row.top}>{(line) => <path d={path(line, true)} stroke={laneColor(line.color)} stroke-width="1.5" fill="none" />}</For>
      <For each={props.row.bottom}>
        {(line) => (
          <path
            d={path(line, false)}
            stroke={laneColor(line.color)}
            stroke-width="1.5"
            fill="none"
            stroke-dasharray={props.pending && line.from === props.row.lane ? '2 2' : undefined}
          />
        )}
      </For>
      <circle
        cx={x(props.row.lane)}
        cy={half}
        r="3.5"
        fill={props.pending ? 'var(--color-bg)' : laneColor(props.row.color)}
        stroke={laneColor(props.row.color)}
        stroke-width="1.5"
      />
    </svg>
  )
}

function Hint(props: { children: string | undefined }) {
  return <div class="px-4 py-1 text-small text-muted">{props.children}</div>
}
