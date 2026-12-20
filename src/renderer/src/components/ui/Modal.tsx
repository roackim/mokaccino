/**
 * A dialog over the window: the window blurred behind, the box in the
 * middle. Escape or a click beside it closes it (`onClose`; none: it stays
 * until answered). Its own Escape: the keys under it never see it.
 */
import { onCleanup, onMount, type JSX } from 'solid-js'

export function Modal(props: {
  /** `alertdialog`: a question to answer. */
  role?: 'dialog' | 'alertdialog'
  /** The id of what names it (its title, its question). */
  labelledby: string
  /** The box's width and spacing (`w-[420px] gap-4`). */
  class: string
  onClose?: () => void
  children: JSX.Element
}) {
  let box!: HTMLDivElement
  const before = document.activeElement as HTMLElement | null
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()
    props.onClose?.()
  }
  onMount(() => document.addEventListener('keydown', key, true))
  onCleanup(() => {
    document.removeEventListener('keydown', key, true)
    if (box.contains(document.activeElement)) before?.focus()
  })
  return (
    <div
      class="pop fixed inset-0 z-40 flex items-center justify-center bg-bg/85 p-8 backdrop-blur-sm"
      onClick={(event) => event.target === event.currentTarget && props.onClose?.()}
    >
      <div
        ref={box}
        role={props.role ?? 'dialog'}
        aria-modal="true"
        aria-labelledby={props.labelledby}
        class={`flex max-w-full flex-col rounded-box border border-edge bg-panel p-5 text-ui shadow-xl ${props.class}`}
      >
        {props.children}
      </div>
    </div>
  )
}
