/**
 * Scrollbars out of sight until wanted: a scroll area's bar shows while the
 * pointer is near it (its right edge, or its bottom edge for a sideways
 * one) and while it scrolls; the stylesheet draws only those
 * (`data-scroll-near`, `data-scrolling`). The bars keep their room: nothing
 * moves when one shows.
 */

/** How near the edge the pointer shows the bar, in px. */
const NEAR = 48
/** How long a bar stays after the last scroll, in ms. */
const LINGER = 900

export function revealScrollbars(): () => void {
  let near: Element | undefined
  let frame = 0
  let last: PointerEvent | undefined
  const timers = new Map<Element, ReturnType<typeof setTimeout>>()

  const mark = (element: Element | undefined) => {
    if (near === element) return
    near?.removeAttribute('data-scroll-near')
    near = element
    element?.setAttribute('data-scroll-near', '')
  }
  const scrollableNear = (element: Element, event: PointerEvent): boolean => {
    const down = element.scrollHeight > element.clientHeight + 1
    const across = element.scrollWidth > element.clientWidth + 1
    if (!down && !across) return false
    const style = getComputedStyle(element)
    const box = element.getBoundingClientRect()
    if (down && /auto|scroll/.test(style.overflowY) && event.clientX >= box.right - NEAR && event.clientX <= box.right + 12) return true
    if (across && /auto|scroll/.test(style.overflowX) && event.clientY >= box.bottom - NEAR / 2 && event.clientY <= box.bottom + 12) return true
    return false
  }
  /** The scroll area under the pointer whose bar it is near, nearest first (seeing through overlays like MessageMap). */
  const find = (event: PointerEvent): Element | undefined => {
    for (let element = event.target as Element | null; element && element !== document.documentElement; element = element.parentElement) {
      if (scrollableNear(element, event)) return element
    }
    for (const x of [event.clientX, event.clientX - 10]) {
      if (x < 0) continue
      for (const element of document.elementsFromPoint(x, event.clientY)) {
        if (element === document.documentElement) break
        if (scrollableNear(element, event)) return element
      }
    }
    return undefined
  }
  const move = (event: PointerEvent) => {
    last = event
    if (frame) return
    frame = requestAnimationFrame(() => {
      frame = 0
      if (last) mark(find(last))
    })
  }
  const leave = () => mark(undefined)
  const scroll = (event: Event) => {
    const element = event.target instanceof Element ? event.target : document.scrollingElement
    if (!element) return
    element.setAttribute('data-scrolling', '')
    clearTimeout(timers.get(element))
    timers.set(
      element,
      setTimeout(() => {
        element.removeAttribute('data-scrolling')
        timers.delete(element)
      }, LINGER),
    )
  }

  document.addEventListener('pointermove', move, { passive: true })
  document.documentElement.addEventListener('pointerleave', leave)
  document.addEventListener('scroll', scroll, { capture: true, passive: true })
  return () => {
    cancelAnimationFrame(frame)
    document.removeEventListener('pointermove', move)
    document.documentElement.removeEventListener('pointerleave', leave)
    document.removeEventListener('scroll', scroll, { capture: true })
    for (const timer of timers.values()) clearTimeout(timer)
  }
}
