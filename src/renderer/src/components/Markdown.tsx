import { createEffect, onCleanup } from 'solid-js'
import { codeTheme, highlightIn } from '../highlight'
import { renderMarkdown } from '../markdown'
import { settledEnd } from '../streaming'
import { StreamRevealer } from '../stream-revealer'
import { api } from '../api'

/**
 * A reply's markdown, rendered at most once a frame while it streams: the
 * blocks done once (kept, a selection in them too), the last one again
 * each frame (streaming.ts); whole once it ends.
 */
export function Markdown(props: { text: string; streaming?: boolean }) {
  let element!: HTMLDivElement
  let frame = 0
  /** While streaming: the text rendered once at the top, its nodes, and the code theme it was painted in. */
  let settled = ''
  let settledNodes = 0
  let painted: unknown
  let ingested = ''
  let shown = ''
  let started = false
  let needsPaint = true
  const revealer = new StreamRevealer()
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
  const copyTimers = new WeakMap<HTMLButtonElement, ReturnType<typeof setTimeout>>()

  /** Paints only the growing end; blocks before `settled` keep their DOM nodes and selections. */
  const paint = (text: string, theme: unknown) => {
    const cut = settledEnd(text)
    // Another text (not this one grown), or another theme: from the start.
    if (!text.startsWith(settled) || cut < settled.length || theme !== painted) {
      element.replaceChildren()
      settled = ''
      settledNodes = 0
    }
    while (element.childNodes.length > settledNodes) element.lastChild!.remove()
    if (cut > settled.length) {
      const done = rendered(text.slice(settled.length, cut))
      element.append(...done)
      settledNodes += done.length
      settled = text.slice(0, cut)
    }
    element.append(...rendered(text.slice(cut)))
    painted = theme
    needsPaint = false
  }

  createEffect(() => {
    const text = props.text
    const streaming = props.streaming
    const theme = codeTheme() // a new theme repaints
    cancelAnimationFrame(frame)
    frame = 0
    if (!streaming) {
      revealer.reset()
      ingested = ''
      shown = ''
      settled = ''
      settledNodes = 0
      started = false
      needsPaint = false
      painted = theme
      element.replaceChildren(...rendered(text))
      return
    }

    const now = performance.now()
    if (!started && ingested === '' && text.length > 0) {
      // A running reply mounted mid-stream (for example, when returning to its tab) is already here.
      revealer.reset()
      ingested = text
      shown = text
      settled = ''
      settledNodes = 0
      needsPaint = true
    } else if (!text.startsWith(ingested)) {
      // Another message, or a reset of this one: reveal the new source from its start.
      revealer.reset()
      ingested = text
      shown = ''
      settled = ''
      settledNodes = 0
      needsPaint = true
      revealer.ingest(text, now)
    } else if (text.length > ingested.length) {
      revealer.ingest(text.slice(ingested.length), now)
      ingested = text
    }
    started = true
    if (theme !== painted) needsPaint = true

    if (reducedMotion?.matches) {
      shown += revealer.flush()
      paint(shown, theme)
      return
    }

    const step = (nowMs: number) => {
      frame = 0
      const chunk = reducedMotion?.matches ? revealer.flush() : revealer.tick(nowMs)
      if (chunk) shown += chunk
      if (chunk || needsPaint || theme !== painted) paint(shown, theme)
      if (revealer.active()) frame = requestAnimationFrame(step)
    }
    if (revealer.active() || needsPaint || theme !== painted) frame = requestAnimationFrame(step)
  })
  onCleanup(() => {
    cancelAnimationFrame(frame)
    revealer.reset()
  })

  // A code block's copy button (made with the HTML, below): its code, as typed.
  const copy = (event: MouseEvent) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.code-copy')
    const code = button?.parentElement?.querySelector('pre code, pre')
    if (!button || !code) return
    const previous = copyTimers.get(button)
    if (previous !== undefined) clearTimeout(previous)
    void api.copy((code.textContent ?? '').replace(/\n$/, '')).catch(() => undefined)
    button.innerHTML = CHECK
    button.dataset.copied = ''
    const timer = setTimeout(() => {
      button.innerHTML = COPY
      delete button.dataset.copied
      copyTimers.delete(button)
    }, 1200)
    copyTimers.set(button, timer)
  }

  return <div ref={element} class="markdown" onClick={copy} />
}

// lucide's copy and check, as its components draw them (14 px).
const svg = (paths: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
const COPY = svg('<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>')
const CHECK = svg('<path d="M20 6 9 17l-5-5"/>')

/** `text`'s HTML nodes: sanitized, its code painted, each block with its copy button. */
function rendered(text: string): Node[] {
  const box = document.createElement('div')
  box.innerHTML = renderMarkdown(text)
  highlightIn(box)
  addCopyButtons(box)
  return [...box.childNodes]
}

/** Each code block in a box with a copy button at its top right (shown on hover). */
function addCopyButtons(root: HTMLElement): void {
  for (const pre of root.querySelectorAll('pre')) {
    const box = document.createElement('div')
    box.className = 'code-box'
    pre.replaceWith(box)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'code-copy'
    button.title = 'Copy'
    button.setAttribute('aria-label', 'Copy the code')
    button.innerHTML = COPY
    box.append(pre, button)
  }
}
