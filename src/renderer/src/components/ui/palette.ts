/**
 * A palette's list (quick open, the folder picker): the chosen row, moved
 * by ↑ ↓ or Ctrl+N / Ctrl+P, round, kept in view; Escape closes the
 * palette, not what is under it (the window's own Escape stops a turn).
 */
import { createSignal, onCleanup, onMount } from 'solid-js'

export function createPalette(count: () => number, list: () => HTMLElement, close: () => void) {
  const [chosen, setChosen] = createSignal(0)
  const move = (by: number) => {
    const rows = count()
    if (!rows) return
    setChosen((now) => (now + by + rows) % rows)
    // Once drawn: the row chosen now, not the one before.
    queueMicrotask(() => list().querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }))
  }
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  onMount(() => document.addEventListener('keydown', escape, true))
  onCleanup(() => document.removeEventListener('keydown', escape, true))
  return {
    chosen,
    setChosen,
    /** The palette's keys, from its input: true when the key was one (its own keys come after). */
    keys(event: KeyboardEvent): boolean {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
      } else if (event.key === 'ArrowDown' || (event.ctrlKey && event.key === 'n')) {
        // Not the window's too (Ctrl+P opens the palette).
        event.preventDefault()
        event.stopPropagation()
        move(1)
      } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key === 'p')) {
        event.preventDefault()
        event.stopPropagation()
        move(-1)
      } else return false
      return true
    },
  }
}
