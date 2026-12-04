import { Brain } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { thoughtFor, type Thinking } from '../transcript'

/** "Thought for 12s" with a brain, which expands to the thinking. */
export function ThinkingLine(props: { part: Thinking }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div class="trail text-muted">
      <button
        type="button"
        class="-mx-1.5 flex items-center gap-2 rounded-ui px-1.5 py-1 text-[13px] hover:bg-raised hover:text-text"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <span class="trail-icon">
          <Brain size={14} class="shrink-0" />
        </span>
        {thoughtFor(props.part) ?? 'Thinking…'}
      </button>
      <Show when={open()}>
        <div class="mt-1 mb-2 ml-6 rounded-box border border-line bg-panel p-3 text-[14px] whitespace-pre-wrap">{props.part.text}</div>
      </Show>
    </div>
  )
}
