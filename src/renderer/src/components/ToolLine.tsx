import { Check, FilePen, FilePlus, FileText, LoaderCircle, MessageCircleQuestion, SquareTerminal, Wrench, X } from 'lucide-solid'
import { createSignal, Match, Show, Switch, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { callSummary, prettyArgs, resultStatus } from '../tools'
import type { Tool } from '../transcript'
import { Diff } from './Diff'

const ICONS: Record<string, (props: { size: number; class: string }) => JSX.Element> = {
  bash: SquareTerminal,
  read: FileText,
  write: FilePlus,
  edit: FilePen,
  ask: MessageCircleQuestion,
}

/** The tool's icon (a wrench for any other, MCP tools included). */
export function ToolIcon(props: { name: string; class?: string }) {
  return <Dynamic component={ICONS[props.name] ?? Wrench} size={14} class={`shrink-0 ${props.class ?? ''}`} />
}

/**
 * `▣ bash pytest -x ✗ exit 1`: the tool colored by its state, what it does
 * muted, how it ended as a small mark. Expands to the arguments and the output; an edit
 * shows its diff inline, open once it is decided.
 */
export function ToolLine(props: { tool: Tool }) {
  const [closed, setClosed] = createSignal<boolean>()
  // While it waits, its diff is in the approval panel: no need to show it twice.
  const open = () => !(closed() ?? (!props.tool.diff || props.tool.state === 'waiting'))
  const setOpen = (value: boolean) => setClosed(!value)
  const result = () =>
    props.tool.outcome ? resultStatus(props.tool.outcome, props.tool.output) : { status: '', output: props.tool.output }
  const failed = () => {
    const status = result().status
    if (status === 'exit 0') return ''
    return status.startsWith('exit ') ? status : status === 'error' ? 'failed' : ''
  }

  /** moka's rule: doing is orange, done ok green, done not ok red. */
  const tone = () => {
    if (props.tool.state !== 'done') return 'text-doing'
    if (failed()) return 'text-failed'
    if (['denied', 'stopped', 'cancelled'].includes(result().status)) return 'text-muted'
    return 'text-done'
  }

  return (
    <div class="trail font-mono text-[13px]">
      <button
        type="button"
        class="-mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-ui px-1.5 py-1 text-left hover:bg-raised"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <span class="trail-icon">
          <ToolIcon name={props.tool.name} class={tone()} />
        </span>
        <span class={`shrink-0 ${tone()}`}>{props.tool.name || '…'}</span>
        <span class="min-w-0 truncate text-muted">{callSummary(props.tool.name, props.tool.args)}</span>
        <span class="ml-auto flex shrink-0 items-center gap-1 pl-2 font-ui text-[12px]">
          <Switch>
            <Match when={props.tool.state === 'waiting'}>
              <span class="text-attention">waiting for you</span>
            </Match>
            <Match when={props.tool.state === 'running' || props.tool.state === 'called'}>
              <LoaderCircle size={13} class="animate-spin text-doing" />
            </Match>
            <Match when={props.tool.state === 'done' && failed()}>
              <X size={13} class="text-failed" />
              <span class="text-failed">{failed()}</span>
            </Match>
            <Match when={props.tool.state === 'done' && ['denied', 'stopped', 'cancelled'].includes(result().status)}>
              <span class="text-muted">{result().status}</span>
            </Match>
            <Match when={props.tool.state === 'done'}>
              <Check size={13} class="text-done" />
            </Match>
          </Switch>
        </span>
      </button>
      <Show when={open()}>
        <div class="mt-1 mb-2 ml-6 rounded-box border border-line bg-panel p-3">
          <Show
            when={props.tool.diff}
            fallback={<pre class="overflow-x-auto whitespace-pre-wrap text-muted">{prettyArgs(props.tool.args)}</pre>}
          >
            <Diff diff={props.tool.diff} />
          </Show>
          <Show when={result().output}>
            <pre class="mt-2 max-h-96 overflow-auto whitespace-pre-wrap">{result().output}</pre>
          </Show>
        </div>
      </Show>
    </div>
  )
}
