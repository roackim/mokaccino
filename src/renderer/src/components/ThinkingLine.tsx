import { Brain } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { thoughtFor, type Thinking } from '../transcript'
import { Markdown } from './Markdown'
import { Fold } from './ToolLine'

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
        <Fold onFold={() => setOpen(false)} />
        {/* Along the trail, quieter than the reply: no box. */}
        <div class="thinking mt-1 mb-3 ml-6 text-[14px] text-muted">
          <Markdown text={props.part.text} />
        </div>
      </Show>
    </div>
  )
}
