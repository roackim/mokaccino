import { Square } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'

/**
 * The message input. Enter sends, Shift+Enter is a new line. While a turn
 * runs, a message steers it, and the stop button (or Esc) stops it.
 */
export function Input(props: { running: boolean; onSend: (text: string) => void; onStop: () => void }) {
  const [text, setText] = createSignal('')
  let area!: HTMLTextAreaElement

  const fit = () => {
    area.style.height = 'auto'
    const max = window.innerHeight * 0.4
    area.style.height = `${Math.min(area.scrollHeight, max)}px`
    // A scrollbar only once the text outgrows the input.
    area.style.overflowY = area.scrollHeight > max ? 'auto' : 'hidden'
  }
  const send = () => {
    const message = text()
    if (!message.trim()) return
    props.onSend(message)
    setText('')
    area.value = ''
    fit()
  }

  return (
    <div class="border-t border-line bg-panel px-4 py-3">
      <div class="mx-auto flex max-w-[860px] items-end gap-2">
        <textarea
          ref={area}
          rows={1}
          autofocus
          class="max-h-[40vh] min-h-9 flex-1 resize-none overflow-hidden rounded-ui border border-line bg-bg px-3 py-2 text-[15px] placeholder:text-muted focus:border-accent focus:outline-none"
          placeholder={props.running ? 'Steer the running turn' : 'Message moka'}
          value={text()}
          onInput={(event) => {
            setText(event.currentTarget.value)
            fit()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
              event.preventDefault()
              send()
            }
          }}
        />
        <Show when={props.running}>
          <button
            type="button"
            title="Stop (Esc)"
            aria-label="Stop the running turn"
            class="flex size-9 shrink-0 items-center justify-center rounded-ui border border-line text-running hover:bg-raised"
            onClick={() => props.onStop()}
          >
            <Square size={14} fill="currentColor" />
          </button>
        </Show>
      </div>
    </div>
  )
}
