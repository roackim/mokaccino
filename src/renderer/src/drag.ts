/**
 * A drag from a handle (a resize edge): the pointer captured on it,
 * `move` at each step, `done` once let go.
 */
export function dragFrom(event: PointerEvent, move: (moved: PointerEvent) => void, done?: () => void): void {
  event.preventDefault()
  const handle = event.currentTarget as HTMLElement
  handle.setPointerCapture(event.pointerId)
  handle.addEventListener('pointermove', move)
  handle.addEventListener(
    'pointerup',
    () => {
      handle.removeEventListener('pointermove', move)
      done?.()
    },
    { once: true },
  )
}
