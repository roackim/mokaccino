/**
 * A drag from a handle (a resize edge): the pointer captured on it,
 * `move` at each step, `done` once let go.
 */
export function dragFrom(event: PointerEvent, move: (moved: PointerEvent) => void, done?: () => void): void {
  if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
  event.preventDefault()
  const handle = event.currentTarget
  try {
    handle.setPointerCapture(event.pointerId)
  } catch {
    // The pointer may already be released; the remaining events still end the drag.
  }
  const controller = new AbortController()
  let ended = false
  const end = () => {
    if (ended) return
    ended = true
    controller.abort()
    done?.()
  }
  const options = { signal: controller.signal }
  handle.addEventListener('pointermove', move, options)
  handle.addEventListener('pointerup', end, options)
  handle.addEventListener('pointercancel', end, options)
  handle.addEventListener('lostpointercapture', end, options)
}
