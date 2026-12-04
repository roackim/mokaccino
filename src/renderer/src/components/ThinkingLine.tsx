import { createSignal, Show } from 'solid-js'
import { thoughtFor, type Thinking } from '../transcript'

/** "thought for 12s", which expands to the thinking. */
export function ThinkingLine(props: { part: Thinking }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div class="text-muted">
      <button
        type="button"
        class="rounded-ui px-1 text-[14px] hover:bg-raised"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        {thoughtFor(props.part) ?? 'thinking…'}
      </button>
      <Show when={open()}>
        <div class="mt-1 mb-2 ml-1 border-l border-line pl-3 text-[14px] whitespace-pre-wrap">{props.part.text}</div>
      </Show>
    </div>
  )
}
