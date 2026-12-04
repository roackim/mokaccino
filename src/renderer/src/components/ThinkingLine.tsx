import { ChevronRight } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { thoughtFor, type Thinking } from '../transcript'

/** "thought for 12s", which expands to the thinking. */
export function ThinkingLine(props: { part: Thinking }) {
  const [open, setOpen] = createSignal(false)
  return (
    <div class="text-muted">
      <button
        type="button"
        class="-mx-1.5 flex items-center gap-2 rounded-ui px-1.5 py-0.5 text-[14px] hover:bg-raised hover:text-text"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <ChevronRight size={13} class={`transition-transform ${open() ? 'rotate-90' : ''}`} />
        {thoughtFor(props.part) ?? 'thinking…'}
      </button>
      <Show when={open()}>
        <div class="mt-1 mb-2 rounded-box border border-line bg-panel p-3 text-[14px] whitespace-pre-wrap">{props.part.text}</div>
      </Show>
    </div>
  )
}
