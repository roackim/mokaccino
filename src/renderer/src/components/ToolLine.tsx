import { ChevronRight } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { callSummary, prettyArgs, resultStatus } from '../tools'
import type { Tool } from '../transcript'
import { Diff } from './Diff'

/**
 * `[bash] pytest -x → exit 1`, which expands to the arguments and the
 * output. An edit shows its diff inline, open once it is decided.
 */
export function ToolLine(props: { tool: Tool }) {
  const [closed, setClosed] = createSignal<boolean>()
  // While it waits, its diff is in the approval panel: no need to show it twice.
  const open = () => !(closed() ?? (!props.tool.diff || props.tool.state === 'waiting'))
  const setOpen = (value: boolean) => setClosed(!value)
  const result = () =>
    props.tool.outcome ? resultStatus(props.tool.outcome, props.tool.output) : { status: '', output: props.tool.output }
  const status = () => {
    const { state } = props.tool
    if (state === 'done') return result().status
    if (state === 'waiting') return 'waiting'
    if (state === 'running') return 'running'
    return ''
  }
  const tone = () => {
    const shown = status()
    if (props.tool.state === 'waiting') return 'text-attention'
    if (props.tool.state === 'running') return 'text-running'
    if (shown === 'ok' || shown === 'exit 0') return 'text-muted'
    return shown ? 'text-failed' : 'text-muted'
  }

  return (
    <div class="font-mono text-[13px]">
      <button
        type="button"
        class="group -mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-ui px-1.5 py-0.5 text-left hover:bg-raised"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <ChevronRight size={13} class={`shrink-0 text-muted transition-transform ${open() ? 'rotate-90' : ''}`} />
        <span class="shrink-0 text-muted">{props.tool.name || '…'}</span>
        <span class="min-w-0 truncate">{callSummary(props.tool.name, props.tool.args)}</span>
        <Show when={status()}>
          <span class={`shrink-0 ${tone()}`}>→ {status()}</span>
        </Show>
      </button>
      <Show when={open()}>
        <div class="mt-1 mb-2 rounded-box border border-line bg-panel p-3">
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
