/**
 * A session as a row (the sidebar's, the project panel's Sessions): its
 * state icon and title, rename and delete on hover and on a right click;
 * and its state at a glance (`sessionState`).
 */
import {
  Brain,
  Hand,
  LoaderCircle,
  MessageCircleQuestion,
  Pencil,
  PenLine,
  Shrink,
  SquareTerminal,
  Trash2,
} from 'lucide-solid'
import { createSignal, Match, Show, Switch, type JSX } from 'solid-js'
import { betweenTurns, type SessionInfo } from '../../../shared'
import { ContextMenu } from './ContextMenu'
import { ToolIcon } from './ui/ToolIcon'
import { NameInput } from './ui/NameInput'
import { chatTitle } from '../sandbox-agents'

/** What a session's row needs (the sidebar's, the project panel's Sessions). */
export interface SessionRowProps {
  session: SessionInfo
  /** The session on screen. */
  active?: string
  onSelect: (id: string) => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
  /** Starts its conversation over (asked first). */
  onReset?: (id: string) => void
  /** Whether the session's input holds a draft. */
  drafted: (id: string) => boolean
}

/** A session's row: its state icon and title; rename and delete on hover. */
export function SessionRow(props: SessionRowProps) {
  const [editing, setEditing] = createSignal(false)
  // Deleting takes two clicks: the trash, then "Delete?" (gone if the pointer leaves).
  const [confirming, setConfirming] = createSignal(false)
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  const active = () => props.active === props.session.id
  /** Bright while it does something, waits for you, has news, or is on screen; else dimmed. */
  const tone = () => {
    const state = sessionState(props.session)
    const live = state === 'running' || state === 'attention' || props.session.unseen
    return live || active() ? 'text-bright' : 'text-muted'
  }
  const finish = (title: string | undefined) => {
    setEditing(false)
    if (title !== undefined && title !== props.session.title) props.onRename(props.session.id, title)
  }

  return (
    <div
      class={`group relative flex h-7 items-center gap-1.5 rounded-ui pr-1 pl-1.5 ${active() ? 'bg-hover' : menu() ? 'bg-raised' : 'hover:bg-raised'}`}
      onMouseLeave={() => !menu() && setConfirming(false)}
      onContextMenu={(event) => {
        event.preventDefault()
        setConfirming(false)
        setMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      <Show when={menu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'Open', act: 'open' as const },
              { label: 'Rename', act: 'rename' as const },
              ...(props.onReset ? [{ label: 'Reset the conversation…', act: 'reset' as const, disabled: !betweenTurns(props.session.status) }] : []),
              'line',
              { label: 'Delete', act: 'delete' as const, danger: true },
            ]}
            onAct={(act) => {
              setMenu(undefined)
              if (act === 'open') props.onSelect(props.session.id)
              else if (act === 'rename') setEditing(true)
              else if (act === 'reset') props.onReset?.(props.session.id)
              else setConfirming(true)
            }}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
      <SessionIcon session={props.session} drafted={props.drafted(props.session.id)} />
      <Show
        when={editing()}
        fallback={
          <>
            <button
              type="button"
              class={`min-w-0 flex-1 truncate text-left ${tone()}`}
              title={chatTitle(props.session)}
              aria-current={active() ? 'page' : undefined}
              onClick={() => props.onSelect(props.session.id)}
              onDblClick={() => setEditing(true)}
            >
              {props.session.title || props.session.setup ? chatTitle(props.session) : <span class="text-muted">New session</span>}
            </button>
            <Show
              when={confirming()}
              fallback={
                <RowActions class={active() ? 'bg-hover' : 'bg-raised'}>
                  <RowButton label="Rename" onClick={() => setEditing(true)}>
                    <Pencil size={14} />
                  </RowButton>
                  <RowButton tone="danger" label="Delete" onClick={() => setConfirming(true)}>
                    <Trash2 size={14} />
                  </RowButton>
                </RowActions>
              }
            >
              <ConfirmDelete text="Delete?" onDelete={() => props.onDelete(props.session.id)} onCancel={() => setConfirming(false)} />
            </Show>
          </>
        }
      >
        <NameInput
          class="field mr-1 min-w-0 flex-1 py-0 text-ui"
          value={props.session.title}
          label="Session title"
          onDone={finish}
        />
      </Show>
    </div>
  )
}

/**
 * What a session is doing, at a glance, in moka's colors: while a turn runs,
 * its current step in `doing` (the tool's icon, a brain while thinking, a
 * pen while writing); `attention` when it waits for you; then a dot, `done`
 * or `failed`, only while not seen; then a pencil if a draft waits in its input;
 * else a hollow dot.
 */
export function SessionIcon(props: { session: SessionInfo; drafted: boolean }) {
  const state = () => sessionState(props.session)
  return (
    <span class="flex size-3.5 shrink-0 items-center justify-center" title={describe(props.session, props.drafted)}>
      {/* Nothing new: a hollow dot (filled: unread, hollow: read). */}
      <Switch fallback={<Dot class="border border-muted" />}>
        <Match when={props.session.status === 'approval'}>
          <Hand size={13} class="text-attention" />
        </Match>
        <Match when={props.session.status === 'question'}>
          <MessageCircleQuestion size={13} class="text-attention" />
        </Match>
        <Match when={state() === 'running' && props.session.activity}>
          {(activity) => (
            <Switch>
              <Match when={activity().doing === 'tool' && activity()}>
                {(tool) => <ToolIcon name={(tool() as { tool: string }).tool} class="text-doing" />}
              </Match>
              <Match when={activity().doing === 'thinking'}>
                <Brain size={13} class="text-doing" />
              </Match>
              <Match when={activity().doing === 'writing'}>
                <PenLine size={13} class="text-doing" />
              </Match>
              <Match when={activity().doing === 'compacting'}>
                <Shrink size={13} class="text-doing" />
              </Match>
            </Switch>
          )}
        </Match>
        <Match when={state() === 'running'}>
          <LoaderCircle size={13} class="animate-spin text-doing" />
        </Match>
        {/* An ended turn is news until seen; then nothing. */}
        <Match when={props.session.unseen && state() === 'failed'}>
          <Dot class="bg-failed" />
        </Match>
        <Match when={props.session.unseen && state() === 'done'}>
          <Dot class="bg-done" />
        </Match>
        {/* Between turns, commands still running in the background. */}
        <Match when={props.session.background}>
          <SquareTerminal size={12} class="text-doing" />
        </Match>
        <Match when={props.drafted}>
          <Pencil size={12} class="text-muted" />
        </Match>
      </Switch>
    </span>
  )
}

function Dot(props: { class: string }) {
  return <span class={`size-1.5 rounded-full ${props.class}`} />
}

function describe(session: SessionInfo, drafted: boolean): string {
  if (session.status === 'approval') return 'Waiting for your approval'
  if (session.status === 'question') return 'Waiting for your answer'
  const activity = session.activity
  if (sessionState(session) === 'running') {
    if (!activity) return 'Starting'
    if (activity.doing === 'tool') return `Running ${activity.tool}`
    return activity.doing === 'thinking' ? 'Thinking' : activity.doing === 'writing' ? 'Writing' : 'Compacting'
  }
  const shells = session.background === 1 ? '1 background shell running' : `${session.background} background shells running`
  if (session.background) return drafted ? `${shells} · draft not sent` : shells
  if (drafted) return 'Draft not sent'
  const state = sessionState(session)
  const unseen = session.unseen ? ', not seen yet' : ''
  return state === 'done' ? `Done${unseen}` : state === 'failed' ? `Failed${unseen}` : 'Not run yet'
}

/** running, attention (waits for you), done, failed, or none. */
export function sessionState(session: SessionInfo): 'running' | 'attention' | 'done' | 'failed' | 'none' {
  if (session.status === 'approval' || session.status === 'question') return 'attention'
  if (session.status === 'starting' || session.status === 'running') return 'running'
  if (session.status === 'crashed' || session.lastOutcome === 'failed') return 'failed'
  if (session.lastOutcome === 'done') return 'done'
  return 'none'
}

/**
 * A row's buttons (a project's, a session's): only while the row is hovered,
 * or reached with the keyboard (not merely clicked: the row would keep them),
 * over the end of the row on the row's own background, so nothing moves.
 */
export function RowActions(props: { class: string; children: JSX.Element }) {
  return (
    <span
      class={`absolute top-1/2 right-1 hidden -translate-y-1/2 items-center gap-0.5 rounded-ui pl-1 group-hover:flex group-has-[:focus-visible]:flex ${props.class}`}
    >
      {props.children}
    </span>
  )
}

/**
 * A row's icon button, the same everywhere in the sidebar: `danger` (remove,
 * delete: always the last, at the far right) in `failed`, else `muted`.
 */
export function RowButton(props: { label: string; tone?: 'danger'; onClick: () => void; children: JSX.Element }) {
  const tone = () => (props.tone === 'danger' ? 'text-failed' : 'text-muted hover:text-bright')
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class={`flex size-6 items-center justify-center rounded-ui hover:bg-edge/60 ${tone()}`}
      onClick={(event) => {
        event.stopPropagation()
        props.onClick()
      }}
    >
      {props.children}
    </button>
  )
}

/**
 * A delete's second click, over a row's actions (the first was the
 * trash): red, focused; leaving it (blur, Escape) cancels.
 */
export function ConfirmDelete(props: { text: string; onDelete: () => void; onCancel: () => void }) {
  return (
    <button
      type="button"
      class="absolute top-1/2 right-1 h-6 -translate-y-1/2 rounded-ui bg-failed px-2 text-label font-medium text-bg hover:brightness-110"
      ref={(element) => queueMicrotask(() => element.focus())}
      onClick={() => props.onDelete()}
      onBlur={() => props.onCancel()}
      onKeyDown={(event) => event.key === 'Escape' && (event.preventDefault(), props.onCancel())}
    >
      {props.text}
    </button>
  )
}
