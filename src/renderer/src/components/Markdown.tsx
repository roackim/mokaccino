import { createEffect, onCleanup } from 'solid-js'
import { codeTheme, highlightIn } from '../highlight'
import { renderMarkdown } from '../markdown'

/** A reply's markdown, rendered at most once a frame while it streams. */
export function Markdown(props: { text: string; streaming?: boolean }) {
  let element!: HTMLDivElement
  let frame = 0

  createEffect(() => {
    const text = props.text
    const streaming = props.streaming
    codeTheme() // a new theme repaints
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      element.innerHTML = renderMarkdown(text)
      highlightIn(element)
      if (streaming) caretInto(element)
    })
  })
  onCleanup(() => cancelAnimationFrame(frame))

  return <div ref={element} class="markdown" />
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
