import { createResource, createEffect, For, on, Show, type JSX } from 'solid-js'
import type { GitFile } from '../../../core/events'
import { baseName } from '../views'
import { GIT_MARKS } from './FilesPanel'

export interface ChangesPanelProps {
  session: string
  /** The files this session's tools changed, with how many times. */
  edited: { path: string; count: number }[]
  /** The view on screen (`kind:path`), marked in the lists. */
  current?: string
  onOpenDiff: (path: string) => void
  onOpenEdits: (path: string) => void
  /** Goes up when the project may have changed (a turn ended): read again. */
  refresh: number
}

/** What changed: the files git says are uncommitted, and the files this session edited. */
export function ChangesPanel(props: ChangesPanelProps) {
  const [git, { refetch }] = createResource(() => props.session, (session) => window.mokaccino.git(session).catch(() => null))
  createEffect(on(() => props.refresh, () => void refetch(), { defer: true }))

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Section title="This session" count={props.edited.length}>
        <Show when={props.edited.length} fallback={<Hint>Nothing edited yet.</Hint>}>
          <For each={props.edited}>
            {(file) => (
              <Row
                path={file.path}
                current={props.current === `edits:${file.path}`}
                onClick={() => props.onOpenEdits(file.path)}
                end={<span class="font-mono text-small text-muted">{file.count === 1 ? '1 edit' : `${file.count} edits`}</span>}
              />
            )}
          </For>
        </Show>
      </Section>
      <Section title="Uncommitted" count={git()?.files.length ?? 0}>
        <Show when={git() !== null} fallback={<Hint>Not a git repository.</Hint>}>
          <Show when={git()?.files.length} fallback={<Hint>{git.loading ? 'Reading…' : 'Nothing to commit.'}</Hint>}>
            <For each={git()!.files}>
              {(file) => (
                <Row
                  path={file.path}
                  current={props.current === `diff:${file.path}`}
                  color={GIT_MARKS[file.status].color}
                  onClick={() => props.onOpenDiff(file.path)}
                  end={<Letter status={file.status} />}
                />
              )}
            </For>
          </Show>
        </Show>
      </Section>
    </div>
  )
}

function Section(props: { title: string; count: number; children: JSX.Element }) {
  return (
    <section class="mb-2">
      <div class="flex h-7 items-center gap-2 px-4 text-small font-medium tracking-wide text-muted uppercase">
        {props.title}
        <Show when={props.count}>
          <span class="font-mono normal-case">{props.count}</span>
        </Show>
      </div>
      {props.children}
    </section>
  )
}

/** A file: its name, then its folder, muted. */
function Row(props: { path: string; current: boolean; color?: string; onClick: () => void; end: JSX.Element }) {
  const folder = () => props.path.slice(0, Math.max(0, props.path.lastIndexOf('/')))
  return (
    <button
      type="button"
      class={`flex h-6 w-full items-center gap-2 px-4 text-left hover:bg-raised ${props.current ? 'bg-hover text-bright' : 'text-text'}`}
      title={props.path}
      onClick={() => props.onClick()}
    >
      <span class={`shrink-0 ${props.color ?? ''}`}>{baseName(props.path)}</span>
      <span class="min-w-0 flex-1 truncate text-small text-muted">{folder()}</span>
      {props.end}
    </button>
  )
}

function Letter(props: { status: GitFile['status'] }) {
  return (
    <span class={`shrink-0 font-mono text-small ${GIT_MARKS[props.status].color}`} title={GIT_MARKS[props.status].title}>
      {props.status === '?' ? 'U' : props.status === 'U' ? '!' : props.status}
    </span>
  )
}

function Hint(props: { children: string }) {
  return <div class="px-4 text-small leading-6 text-muted">{props.children}</div>
}
