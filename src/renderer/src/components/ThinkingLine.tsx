import { Brain } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { thoughtFor, type Thinking } from '../transcript'
import { Markdown } from './Markdown'
import { ActionBar, CopyAction } from './Actions'
import { Fold } from './ui/Fold'

/** "Thought for 12s" with a brain, which expands to the thinking. */
export function ThinkingLine(props: { part: Thinking }) {
  const [open, setOpen] = createSignal(false)
  const thinking = () => thoughtFor(props.part) === null
  return (
    <div class="trail text-muted">
      <button
        type="button"
        class={`-mx-1.5 flex items-center gap-2 rounded-ui px-1.5 py-0.5 text-trail leading-snug hover:bg-raised ${
          thinking() ? 'text-doing' : 'hover:text-text'
        }`}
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
        <div class="group/thought thinking relative mt-1 mb-2.5 ml-6 pr-8 text-trail text-muted">
          <Markdown text={props.part.text} streaming={thinking()} />
          <ActionBar class="-top-1 right-0 hidden group-hover/thought:flex">
            <CopyAction text={() => props.part.text} label="Copy the thinking" />
          </ActionBar>
        </div>
      </Show>
    </div>
  )
}
