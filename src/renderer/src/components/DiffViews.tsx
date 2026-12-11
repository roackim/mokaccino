import type { Project } from '../../../shared'
import { createResource, For, Match, Switch, type JSX } from 'solid-js'
import { addedDiff, decodeText, diffRows, languageOf, type DiffRow } from '../views'
import { CodeBlock } from './CodeBlock'
import { errorText } from '../notices'
import { api } from '../api'

/**
 * A file against the last commit: git's diff, or the whole file when git
 * does not know it yet. Its tab says which file; `refresh` goes up: read again.
 */
export function GitDiffView(props: { project: Project; path: string; refresh: number }) {
  const [diff] = createResource(
    () => ({ project: props.project, path: props.path, refresh: props.refresh }),
    async ({ project, path }) => {
      const diff = await api.diff(project, path)
      if (diff !== '') return diff
      // Untracked (or unchanged): the file whole, as added, when it is there.
      const file = await api.bytes(project, path).catch(() => undefined)
      const text = file?.data === undefined ? null : decodeText(file.data)
      return text ? addedDiff(path, text) : ''
    },
  )
  return (
    <div class="tab-view flex min-h-0 flex-1 flex-col overflow-auto">
      <Switch>
        <Match when={diff.error as Error | undefined}>{(error) => <Note>Cannot read it: {errorText(error())}</Note>}</Match>
        <Match when={diff.loading && !diff.latest}>
          <Note>Reading…</Note>
        </Match>
        <Match when={diff() === null}>
          <Note>No repository here, or no commit yet.</Note>
        </Match>
        <Match when={diff() === ''}>
          <Note>No change since the last commit.</Note>
        </Match>
        <Match when={diff()}>{(text) => <CodeDiff path={props.path} rows={diffRows(text())} />}</Match>
      </Switch>
    </div>
  )
}

function Note(props: { children: JSX.Element }) {
  return <div class="p-4 text-label text-muted">{props.children}</div>
}

/**
 * A diff drawn as the code viewer draws a file: highlighted, the old and
 * the new line numbers at the left (sticky), added lines tinted green,
 * removed red, a gap line between hunks. In a tab (`.tab-view`) at the
 * file viewer's size; in the chat (a tool's edit) at the code's.
 */
export function CodeDiff(props: { path: string; rows: DiffRow[] }) {
  const column = (pick: (row: DiffRow) => number | undefined) =>
    props.rows.map((row) => (row.kind === 'gap' ? '⋯' : (pick(row) ?? ''))).join('\n')
  const marks = () => props.rows.map((row) => (row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' ')).join('\n')
  return (
    <div class="code-view relative flex min-h-full w-max min-w-full">
      {/* The rows' colors, faint over the code and the gutter: one band a line. */}
      <div class="diff-bands pointer-events-none absolute inset-x-0" aria-hidden="true">
        <For each={props.rows}>{(row) => <div class={`diff-band diff-band-${row.kind}`} />}</For>
      </div>
      <div class="sticky left-0 z-10 flex bg-bg select-none" aria-hidden="true">
        <div class="code-gutter pl-4 text-right text-muted">{column((row) => row.old)}</div>
        <div class="code-gutter pl-3 text-right text-muted">{column((row) => row.new)}</div>
        <div class="code-gutter diff-marks px-3">{marks()}</div>
      </div>
      <CodeBlock class="relative min-w-0 flex-1" lang={languageOf(props.path)} text={props.rows.map((row) => row.text).join('\n')} />
    </div>
  )
}
