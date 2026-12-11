/**
 * A dropdown's behaviour (a picker, a popover), on its root element: open
 * or not; closed by a press outside it, by the focus going elsewhere (not
 * nowhere: a window switch), or by Escape, kept from what is under.
 * Closing gives the focus back to its first button (the trigger) unless
 * the user went elsewhere.
 */
import { createSignal, onCleanup } from 'solid-js'

export function createDropdown(root: () => HTMLElement) {
  const [open, setOpen] = createSignal(false)
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) root().querySelector<HTMLElement>('button')?.focus()
  }
  const outside = (event: MouseEvent) => open() && !root().contains(event.target as Node) && close(false)
  document.addEventListener('mousedown', outside)
  onCleanup(() => document.removeEventListener('mousedown', outside))
  return {
    open,
    setOpen,
    close,
    /** Escape while open: closed, and true (the key is the dropdown's). */
    escape(event: KeyboardEvent): boolean {
      if (!open() || event.key !== 'Escape') return false
      event.preventDefault()
      event.stopPropagation()
      close()
      return true
    },
    /** For the root's `onFocusOut`. */
    focusOut(event: FocusEvent) {
      const to = event.relatedTarget as Node | null
      if (open() && to && !root().contains(to)) close(false)
    },
  }
}
