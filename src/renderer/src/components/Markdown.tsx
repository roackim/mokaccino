import { createEffect, onCleanup } from 'solid-js'
import { codeTheme, highlightIn } from '../highlight'
import { renderMarkdown } from '../markdown'
import { settledEnd } from '../streaming'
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

  createEffect(() => {
    const text = props.text
    const streaming = props.streaming
    const theme = codeTheme() // a new theme repaints
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      if (!streaming) {
        element.replaceChildren(...rendered(text))
        settled = ''
        settledNodes = 0
        return
      }
      const cut = settledEnd(text)
      // Another text (not this one grown), or another theme: from the start.
      if (!text.startsWith(settled) || cut < settled.length || theme !== painted) {
        element.replaceChildren()
        settled = ''
        settledNodes = 0
        painted = theme
      }
      while (element.childNodes.length > settledNodes) element.lastChild!.remove()
      if (cut > settled.length) {
        const done = rendered(text.slice(settled.length, cut))
        element.append(...done)
        settledNodes += done.length
        settled = text.slice(0, cut)
      }
      element.append(...rendered(text.slice(cut)))
      caretInto(element)
    })
  })
  onCleanup(() => cancelAnimationFrame(frame))

  // A code block's copy button (made with the HTML, below): its code, as typed.
  const copy = (event: MouseEvent) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('.code-copy')
    const code = button?.parentElement?.querySelector('pre code, pre')
    if (!button || !code) return
    void api.copy((code.textContent ?? '').replace(/\n$/, ''))
    button.innerHTML = CHECK
    button.dataset.copied = ''
    setTimeout(() => {
      button.innerHTML = COPY
      delete button.dataset.copied
    }, 1200)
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

/** The streaming caret, at the end of the last block (inside a code block's code). */
function caretInto(root: HTMLElement): void {
  let target: Element = root
  while (target.lastElementChild && !['TABLE', 'HR', 'CODE'].includes(target.lastElementChild.tagName)) {
    target = target.lastElementChild
    if (target.tagName === 'PRE') {
      target = target.querySelector('code') ?? target
      break
    }
  }
  const caret = document.createElement('span')
  caret.className = 'caret'
  target.append(caret)
}
