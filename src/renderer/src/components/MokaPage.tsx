/**
 * A moka settings page's frame: its header, moka's problems elsewhere, its
 * form once moka's config is read, and the save bar while it has changes.
 */
import { For, onMount, Show, type JSX } from 'solid-js'
import { FILES, load, loaded, mokaDirty, mokaProblems, otherProblems, revert, save, stale, status, unreadable, type MokaPart } from '../moka-config'
import { Header, Problem } from './ui/settings'
import { Loading } from './ui/Loading'

/** A moka page: its header, moka's other problems, its body once loaded, then the save bar. */
export function MokaPage(props: {
  part: MokaPart
  title: string
  note: string
  file: string
  onSaved: () => void
  /** At the header's right (the servers' check). */
  actions?: JSX.Element
  /** No save bar: each entry saves itself (servers). */
  bySelf?: boolean
  children: JSX.Element
}) {
  onMount(() => void load())
  const unread = () => loaded()?.unread.filter((error) => FILES[props.part](error.split(':')[0]!)) ?? []
  return (
    <>
      <div class="relative">
        <Header title={props.title} note={props.note} />
        <div class="absolute top-0 right-0">{props.actions}</div>
      </div>
      <For each={unread()}>
        {(error) => <Problem text={`${error}. Saving replaces the file (the old one is kept as .bak).`} />}
      </For>
      <Show
        when={loaded()}
        fallback={
          <Show when={unreadable()} fallback={<Loading label="Reading moka's config" class="h-48" />}>
            <p class="text-label text-muted">moka's config could not be read: {unreadable()}</p>
          </Show>
        }
      >
        {props.children}
      </Show>
      <Show when={otherProblems().length}>
        <details class="rounded-box border border-line px-4 py-2.5 text-small">
          <summary class="cursor-pointer text-muted">moka also reports {otherProblems().length} problem(s) elsewhere</summary>
          <ul class="mt-2 flex flex-col gap-1">
            <For each={otherProblems()}>
              {(problem) => (
                <li class="text-failed">
                  <Show when={problem.file}>
                    <span class="font-mono text-meta text-muted">{problem.file}: </span>
                  </Show>
                  {problem.message}
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
      <p class="font-mono text-meta text-muted/80">
        {loaded()?.folder}/{props.file}
      </p>
      <Show when={!props.bySelf}>
        <SaveBar part={props.part} onSaved={props.onSaved} />
      </Show>
    </>
  )
}

/** At the bottom of the page while it has changes; then what saving gave. */
function SaveBar(props: { part: MokaPart; onSaved: () => void }) {
  const state = () => status[props.part] ?? {}
  return (
    <div class="sticky bottom-4 z-10 flex flex-col gap-2">
      <Show when={state().error}>
        <p role="alert" class="rounded-box border border-failed/40 bg-bg px-4 py-2 text-small text-failed">
          {state().error}
        </p>
      </Show>
      <Show
        when={mokaDirty(props.part)}
        fallback={
          <Show when={state().done}>
            <p role="status" class="rounded-box border border-line bg-bg px-4 py-2.5 text-small text-muted">
              Saved. New sessions use it; an open session keeps its moka until it restarts.{' '}
              {mokaProblems(props.part).length ? 'moka found problems, shown above.' : 'moka found no problem.'}
            </p>
          </Show>
        }
      >
        <div class="pop flex items-center gap-3 rounded-box border border-edge bg-bg px-4 py-2.5">
          <span class={`size-1.5 rounded-full ${stale[props.part] ? 'bg-attention' : 'bg-accent'}`} />
          <span role={stale[props.part] ? 'alert' : undefined} class="flex-1 text-label text-text">
            {stale[props.part] ? 'The files changed on disk since: Revert takes them, Save writes yours over them' : 'Unsaved changes'}
          </span>
          <button type="button" class="button" disabled={state().busy} onClick={() => revert(props.part)}>
            Revert
          </button>
          <button
            type="button"
            class="button-primary"
            disabled={state().busy}
            onClick={() => void save(props.part, props.onSaved, !!stale[props.part])}
          >
            {stale[props.part] ? 'Save over' : 'Save'}
          </button>
        </div>
      </Show>
    </div>
  )
}
