import { createResource, Match, Switch, type JSX } from 'solid-js'
import { addedDiff, decodeText } from '../views'
import { Diff } from './Diff'

/**
 * A file against the last commit: git's diff, or the whole file when git
 * does not know it yet. Its tab says which file; `refresh` goes up: read again.
 */
export function GitDiffView(props: { session: string; path: string; refresh: number }) {
  const [diff] = createResource(
    () => ({ session: props.session, path: props.path, refresh: props.refresh }),
    async ({ session, path }) => {
      const diff = await window.mokaccino.diff(session, path)
      if (diff !== '') return diff
      // Untracked (or unchanged): the file whole, as added, when it is there.
      const file = await window.mokaccino.bytes(session, path).catch(() => undefined)
      const text = file?.data === undefined ? null : decodeText(file.data)
      return text ? addedDiff(path, text) : ''
    },
  )
  return (
    <div class="tab-view min-h-0 flex-1 overflow-auto">
      <Switch>
        <Match when={diff.error as Error | undefined}>{(error) => <Note>Cannot read it: {error().message}</Note>}</Match>
        <Match when={diff.loading && !diff.latest}>
          <Note>Reading…</Note>
        </Match>
        <Match when={diff() === null}>
          <Note>No repository here, or no commit yet.</Note>
        </Match>
        <Match when={diff() === ''}>
          <Note>No change since the last commit.</Note>
        </Match>
        <Match when={diff()}>{(text) => <Diff diff={text()} />}</Match>
      </Switch>
    </div>
  )
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}
