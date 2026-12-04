import { ArrowUp, Square } from 'lucide-solid'
import { createEffect, Show, type JSX } from 'solid-js'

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
  /** Under the text, left of the send button: the session's settings. */
  footer?: JSX.Element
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

  const empty = () => !text().trim()

  return (
    <div class="px-4 pb-4">
      <div
        class="mx-auto flex max-w-[860px] cursor-text flex-col rounded-box border border-edge bg-panel transition-colors focus-within:border-muted"
        onMouseDown={(event) => {
          // A click on the box's empty space focuses the text, not nothing.
          if (event.target === event.currentTarget) {
            event.preventDefault()
            area.focus()
          }
        }}
      >
        <textarea
          ref={(element) => {
            area = element
            props.ref?.(element)
          }}
          rows={1}
          class="max-h-[40vh] min-h-11 resize-none overflow-hidden bg-transparent px-4 pt-3 pb-1 text-[15px] text-bright placeholder:text-muted focus:outline-none focus-visible:outline-none"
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
        <div class="flex min-h-10 items-center gap-1 pr-2 pb-2 pl-2">
          <div class="flex min-w-0 flex-1 items-center">{props.footer}</div>
          <Show
            when={props.running && empty()}
            fallback={
              <button
                type="button"
                title={props.running ? 'Steer (Enter)' : 'Send (Enter)'}
                aria-label={props.running ? 'Steer the running turn' : 'Send'}
                disabled={empty()}
                class="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent text-bg transition-opacity disabled:opacity-25"
                onClick={send}
              >
                <ArrowUp size={16} stroke-width={2.5} />
              </button>
            }
          >
            <button
              type="button"
              title="Stop (Esc)"
              aria-label="Stop the running turn"
              class="flex size-7 shrink-0 items-center justify-center rounded-full bg-bright text-bg hover:bg-text"
              onClick={() => props.onStop()}
            >
              <Square size={11} fill="currentColor" />
            </button>
          </Show>
        </div>
      </div>
    </div>
  )
}
