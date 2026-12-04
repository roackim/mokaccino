import { Square } from 'lucide-solid'
import { createEffect, Show } from 'solid-js'

export interface InputProps {
  running: boolean
  /** The draft, kept by the app (the pending panel reads it). */
  text: string
  onText: (text: string) => void
  onSend: (text: string) => void
  onStop: () => void
  /** Tab: moves the focus to the pending panel, if there is one (true when it did). */
  onTab: () => boolean
  ref?: (area: HTMLTextAreaElement) => void
}

/**
 * The message input. Enter sends, Shift+Enter is a new line. While a turn
 * runs, a message steers it, and the stop button (or Esc) stops it.
 */
export function Input(props: InputProps) {
  let area!: HTMLTextAreaElement
  const text = () => props.text
  const setText = (value: string) => props.onText(value)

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
  }
  // Fits the height to the text, however it changed.
  createEffect(() => {
    text()
    queueMicrotask(fit)
  })

  return (
    <div class="border-t border-line bg-panel px-4 py-3">
      <div class="mx-auto flex max-w-[860px] items-end gap-2">
        <textarea
          ref={(element) => {
            area = element
            props.ref?.(element)
          }}
          rows={1}
          autofocus
          class="max-h-[40vh] min-h-9 flex-1 resize-none overflow-hidden rounded-ui border border-line bg-bg px-3 py-2 text-[15px] placeholder:text-muted focus:border-accent focus:outline-none"
          placeholder={props.running ? 'Steer the running turn' : 'Message moka'}
          value={text()}
          onInput={(event) => setText(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Tab' && !event.shiftKey && props.onTab()) {
              event.preventDefault()
              return
            }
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
