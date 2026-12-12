import { For } from 'solid-js'
import { languageOf, type DiffRow } from '../views'
import { CodeBlock } from './CodeBlock'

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
