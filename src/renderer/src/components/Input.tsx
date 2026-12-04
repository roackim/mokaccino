import { CornerDownLeft, Square } from 'lucide-solid'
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
  /** Under the box: the session's settings. */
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
    <div class="px-4 pb-3">
      <div class="mx-auto max-w-[860px]">
        <div
          class="flex cursor-text items-end rounded-box border border-line bg-panel transition-colors not-focus-within:hover:border-edge focus-within:border-accent focus-within:bg-raised in-[.away]:border-line! in-[.away]:bg-panel!"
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
            class="max-h-[40vh] min-h-12 flex-1 resize-none overflow-hidden bg-transparent py-3 pl-4 text-[15px] text-muted transition-colors placeholder:text-muted/70 focus:text-bright focus:outline-none in-[.away]:text-muted! focus-visible:outline-none"
            placeholder={props.running ? 'Steer' : 'Message'}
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
          <Show
            when={props.running && empty()}
            fallback={
              <button
                type="button"
                title={props.running ? 'Steer (Enter)' : 'Send (Enter)'}
                aria-label={props.running ? 'Steer the running turn' : 'Send'}
                disabled={empty()}
                class="m-1.5 flex size-9 shrink-0 items-center justify-center rounded-ui text-muted transition-colors enabled:text-bright enabled:hover:bg-hover disabled:opacity-60"
                onClick={send}
              >
                <CornerDownLeft size={18} />
              </button>
            }
          >
            <button
              type="button"
              title="Stop (Esc)"
              aria-label="Stop the running turn"
              class="m-1.5 flex size-9 shrink-0 items-center justify-center rounded-ui text-bright hover:bg-hover"
              onClick={() => props.onStop()}
            >
              <Square size={13} fill="currentColor" />
            </button>
          </Show>
        </div>
        <div class="flex h-9 items-center pt-1">{props.footer}</div>
      </div>
    </div>
  )
}
