import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js'

/** Fast scroll duration (ms) for jumping to a message. */
const JUMP_MS = 120

/**
 * Beside the transcript's scrollbar, one dash per message you sent, the one
 * in view brighter; hovered, the messages' first lines, a click scrolls to
 * one. Only with two messages or more.
 */
export function MessageMap(props: { scroller: () => HTMLElement | undefined; messages: string[] }) {
  /** The message in view: the last one whose top is above the view's upper third. */
  const [current, setCurrent] = createSignal(0)
  const [open, setOpen] = createSignal(false)
  let dashes: HTMLElement | undefined
  let menu: HTMLDivElement | undefined
  const bubbles = () => [...(props.scroller()?.querySelectorAll<HTMLElement>('[data-user-message]') ?? [])]
  /**
   * The message clicked: it is the one in view until you scroll yourself
   * (a message near the end cannot reach the top, nor the third line).
   */
  let pinned: number | undefined
  let frame = 0

  const stop = () => {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
  }

  const update = () => {
    const scroller = props.scroller()
    if (!scroller || frame) return
    if (pinned !== undefined) return setCurrent(pinned)
    const line = scroller.getBoundingClientRect().top + scroller.clientHeight / 3
    let at = 0
    bubbles().forEach((bubble, index) => {
      if (bubble.getBoundingClientRect().top <= line) at = index
    })
    setCurrent(at)
  }

  createEffect(() => {
    const scroller = props.scroller()
    if (!scroller) return
    const scrolled = () => {
      if (!frame) pinned = undefined
      update()
    }
    const interrupt = () => {
      if (!frame && pinned === undefined) return
      stop()
      pinned = undefined
      update()
    }
    scroller.addEventListener('scroll', scrolled, { passive: true })
    scroller.addEventListener('wheel', interrupt, { passive: true })
    scroller.addEventListener('pointerdown', interrupt, { passive: true })
    scroller.addEventListener('touchstart', interrupt, { passive: true })
    const observer = new ResizeObserver(update)
    if (scroller.firstElementChild) observer.observe(scroller.firstElementChild)
    update()
    onCleanup(() => {
      stop()
      scroller.removeEventListener('scroll', scrolled)
      scroller.removeEventListener('wheel', interrupt)
      scroller.removeEventListener('pointerdown', interrupt)
      scroller.removeEventListener('touchstart', interrupt)
      observer.disconnect()
    })
  })

  // Keep the active dash visible when a long chat overflows the dash rail.
  createEffect(() => {
    const at = current()
    dashes?.children[at]?.scrollIntoView({ block: 'nearest' })
  })
  // When the menu opens, keep the active message in view.
  createEffect(() => {
    if (!open()) return
    const at = current()
    queueMicrotask(() => menu?.children[at]?.scrollIntoView({ block: 'nearest' }))
  })

  const go = (index: number) => {
    const scroller = props.scroller()
    const bubble = bubbles()[index]
    if (!scroller || !bubble) return
    stop()
    const target = Math.min(
      scroller.scrollHeight - scroller.clientHeight,
      Math.max(0, scroller.scrollTop + bubble.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 24),
    )
    pinned = index
    setCurrent(index)
    const start = scroller.scrollTop
    const delta = target - start
    if (Math.abs(delta) <= 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      scroller.scrollTop = target
      return
    }
    const began = performance.now()
    const step = (now: number) => {
      const progress = Math.min(1, (now - began) / JUMP_MS)
      const eased = 1 - (1 - progress) ** 3
      scroller.scrollTop = start + delta * eased
      if (progress < 1) {
        frame = requestAnimationFrame(step)
      } else {
        frame = 0
      }
    }
    frame = requestAnimationFrame(step)
  }
  const first = (text: string) => text.trim().split('\n')[0]?.trim() || '(an image)'

  return (
    <Show when={props.messages.length > 1}>
      <div
        class="absolute top-1/2 right-4 z-10 -translate-y-1/2"
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
      >
        <nav
          ref={dashes}
          class="no-scrollbar flex max-h-[50vh] w-7 flex-col items-end gap-1.5 overflow-y-auto py-2"
          aria-label="Your messages"
        >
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
            ref={menu}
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
