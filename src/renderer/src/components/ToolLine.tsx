import { createSignal, Show } from 'solid-js'
import { callSummary, prettyArgs, resultStatus } from '../tools'
import type { Tool } from '../transcript'

/** `[bash] pytest -x → exit 1`, which expands to the arguments and the output. */
export function ToolLine(props: { tool: Tool }) {
  const [open, setOpen] = createSignal(false)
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
        class="flex w-full min-w-0 items-baseline gap-2 rounded-ui px-1 text-left hover:bg-raised"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <span class="shrink-0 text-muted">[{props.tool.name || '…'}]</span>
        <span class="min-w-0 truncate">{callSummary(props.tool.name, props.tool.args)}</span>
        <Show when={status()}>
          <span class={`shrink-0 ${tone()}`}>→ {status()}</span>
        </Show>
      </button>
      <Show when={open()}>
        <div class="mt-1 mb-2 ml-1 border-l border-line pl-3">
          <pre class="overflow-x-auto whitespace-pre-wrap text-muted">{prettyArgs(props.tool.args)}</pre>
          <Show when={result().output}>
            <pre class="mt-2 max-h-96 overflow-auto whitespace-pre-wrap">{result().output}</pre>
          </Show>
        </div>
      </Show>
    </div>
  )
}
