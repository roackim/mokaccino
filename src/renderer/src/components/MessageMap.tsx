import { createSignal, For, onCleanup, onMount, Show } from 'solid-js'

/**
 * Beside the transcript's scrollbar, one dash per message you sent, the one
 * in view brighter; hovered, the messages' first lines, a click scrolls to
 * one. Only with two messages or more.
 */
export function MessageMap(props: { scroller: () => HTMLElement | undefined; messages: string[] }) {
  /** The message in view: the last one whose top is above the view's upper third. */
  const [current, setCurrent] = createSignal(0)
  const [open, setOpen] = createSignal(false)
  const bubbles = () => [...(props.scroller()?.querySelectorAll<HTMLElement>('[data-user-message]') ?? [])]
  /**
   * The message clicked: it is the one in view until you scroll yourself
   * (a message near the end cannot reach the top, nor the third line).
   * `going`: the scroll it started is still moving.
   */
  let pinned: number | undefined
  let going = false

  const update = () => {
    const scroller = props.scroller()
    if (!scroller || going) return
    if (pinned !== undefined) return setCurrent(pinned)
    const line = scroller.getBoundingClientRect().top + scroller.clientHeight / 3
    let at = 0
    bubbles().forEach((bubble, index) => {
      if (bubble.getBoundingClientRect().top <= line) at = index
    })
    setCurrent(at)
  }
  onMount(() => {
    const scroller = props.scroller()
    if (!scroller) return
    // A scroll once the click's own is over: yours, the pin goes.
    const scrolled = () => {
      if (!going) pinned = undefined
      update()
    }
    const ended = () => {
      going = false
      update()
    }
    scroller.addEventListener('scroll', scrolled, { passive: true })
    scroller.addEventListener('scrollend', ended)
    const observer = new ResizeObserver(update)
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
    update()
    onCleanup(() => {
      scroller.removeEventListener('scroll', scrolled)
      scroller.removeEventListener('scrollend', ended)
      observer.disconnect()
    })
  })

  const go = (index: number) => {
    const scroller = props.scroller()
    const bubble = bubbles()[index]
    if (!scroller || !bubble) return
    const top = Math.min(
      scroller.scrollHeight - scroller.clientHeight,
      Math.max(0, scroller.scrollTop + bubble.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24),
    )
    pinned = index
    setCurrent(index)
    // Already there: no scroll comes, nothing to wait for.
    going = Math.abs(top - scroller.scrollTop) > 1
    scroller.scrollTo({ top, behavior: 'smooth' })
  }
  const first = (text: string) => text.trim().split('\n')[0]?.trim() || '(an image)'

  return (
    <Show when={props.messages.length > 1}>
      <div
        class="absolute top-1/2 right-4 z-10 -translate-y-1/2"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <nav class="flex max-h-[50vh] w-7 flex-col items-end gap-1.5 overflow-hidden py-2" aria-label="Your messages">
          <For each={props.messages}>
            {(_, index) => (
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                class={`h-0.5 shrink-0 rounded-full transition-[width,background-color] ${index() === current() ? 'w-4 bg-bright' : 'w-2.5 bg-edge hover:bg-muted'}`}
                onClick={() => go(index())}
              />
            )}
          </For>
        </nav>
        <Show when={open()}>
          <div
            class="pop absolute top-1/2 right-full max-h-[60vh] w-72 -translate-y-1/2 overflow-y-auto will-change-transform rounded-box border border-edge bg-panel p-1 shadow-xl shadow-black"
            role="menu"
            aria-label="Go to a message"
          >
            <For each={props.messages}>
              {(text, index) => (
                <button
                  type="button"
                  role="menuitem"
                  title={text}
                  class={`block h-7 w-full truncate rounded-ui px-2.5 text-left text-label hover:bg-hover ${index() === current() ? 'text-bright' : 'text-muted hover:text-text'}`}
                  onClick={() => go(index())}
                >
                  {first(text)}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Show>
  )
}
