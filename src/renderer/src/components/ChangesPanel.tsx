import { createResource, createEffect, createSignal, For, on, Show, type JSX } from 'solid-js'
import type { GitFile, Project } from '../../../shared'
import { baseName } from '../views'
import { errorText } from '../notices'
import { api } from '../api'
import { gitLetter, GIT_MARKS } from '../git-marks'

export interface ChangesPanelProps {
  /** The project on screen (no session needed). */
  project: Project
  /** The view on screen (`kind:path`), marked in the lists. */
  current?: string
  /** Opens a file's diff: as a preview, or kept (`keep`: a double click). */
  onOpenDiff: (path: string, keep?: boolean) => void
  /** Goes up when the project may have changed (a turn ended): read again. */
  refresh: number
}

/** What changed in the project: the files git says are uncommitted (every chat shares one working tree). */
export function ChangesPanel(props: ChangesPanelProps) {
  // Why git could not answer (its sandbox not ready, no git in it): said instead of "not a repository".
  const [failed, setFailed] = createSignal<string>()
  const [git, { refetch }] = createResource(
    () => props.project,
    (project) =>
      api.git(project).then(
        (state) => (setFailed(undefined), state),
        (error: unknown) => (setFailed(errorText(error)), null),
      ),
  )
  createEffect(on(() => props.refresh, () => void refetch(), { defer: true }))

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Section title="Uncommitted" count={git()?.files.length ?? 0}>
        <Show when={git() !== null} fallback={<Hint>{failed() ?? 'Not a git repository.'}</Hint>}>
          <Show when={git()?.files.length} fallback={<Hint>{git.loading ? 'Reading…' : 'Nothing to commit.'}</Hint>}>
            <For each={git()!.files}>
              {(file) => (
                <Row
                  path={file.path}
                  current={props.current === `diff:${file.path}`}
                  color={GIT_MARKS[file.status].color}
                  onClick={() => props.onOpenDiff(file.path)}
                  onDblClick={() => props.onOpenDiff(file.path, true)}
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
function Row(props: { path: string; current: boolean; color?: string; onClick: () => void; onDblClick: () => void; end: JSX.Element }) {
  const folder = () => props.path.slice(0, Math.max(0, props.path.lastIndexOf('/')))
  return (
    <button
      type="button"
      class={`flex h-6 w-full items-center gap-2 px-4 text-left hover:bg-raised ${props.current ? 'bg-hover text-bright' : 'text-text'}`}
      title={props.path}
      onClick={() => props.onClick()}
      onDblClick={() => props.onDblClick()}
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
      {gitLetter(props.status)}
    </span>
  )
}

function Hint(props: { children: string }) {
  return <div class="px-4 text-small leading-6 text-muted">{props.children}</div>
}
