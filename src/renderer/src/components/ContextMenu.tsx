import { createEffect, For, onCleanup, onMount, Show, type JSX } from 'solid-js'

/** A row of a right-click menu: its label, its action, its key at the right. */
export interface MenuItem<Action extends string> {
  label: string
  act: Action
  /** Its key, shown at the right. */
  hint?: string
  danger?: boolean
  disabled?: boolean
  /** Has the focus when the menu opens (else the first row). */
  focus?: boolean
}

/** A menu at the pointer, kept in the window; gone with a click elsewhere, Escape, or the window losing focus. */
export function ContextMenu<Action extends string>(props: {
  x: number
  y: number
  items: (MenuItem<Action> | 'line')[]
  onAct: (action: Action) => void
  onClose: () => void
}) {
  let box!: HTMLDivElement
  // Where the focus was (the row right-clicked): it goes back there, so the keys still act on the tree.
  const before = document.activeElement as HTMLElement | null
  let closedByPointer = false
  let acted = false
  const act = (action: Action) => {
    acted = true
    props.onAct(action)
  }
  createEffect(() => {
    const { width, height } = box.getBoundingClientRect()
    box.style.left = `${Math.max(4, Math.min(props.x, window.innerWidth - width - 4))}px`
    box.style.top = `${Math.max(4, Math.min(props.y, window.innerHeight - height - 4))}px`
  })
  onCleanup(() => {
    const inside = !document.activeElement || document.activeElement === document.body || box.contains(document.activeElement)
    if (!closedByPointer && !acted && inside) before?.focus()
  })
  onMount(() => {
    ;(box.querySelector<HTMLButtonElement>('[data-focus]') ?? box.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus()
    const outside = (event: Event) => {
      if (box.contains(event.target as Node)) return
      closedByPointer = true
      props.onClose()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        // This, not the turn: the window's Escape leaves one taken.
        event.preventDefault()
        props.onClose()
        return
      }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      const buttons = [...box.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
      if (!buttons.length) return
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next =
        at < 0
          ? event.key === 'ArrowUp'
            ? buttons.length - 1
            : 0
          : (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
      buttons[next]?.focus()
    }
    const close = () => props.onClose()
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
    })
  })
  return (
    <div
      ref={box}
      role="menu"
      class="pop fixed z-50 w-max max-w-[calc(100vw-8px)] min-w-52 rounded-box border border-edge bg-panel p-1 text-label shadow-2xl shadow-black"
      onContextMenu={(event) => event.preventDefault()}
    >
      <For each={props.items}>
        {(item) =>
          item === 'line' ? (
            <div class="mx-1 my-1 h-px bg-line" role="separator" />
          ) : (
            <MenuRow item={item} onAct={act} />
          )
        }
      </For>
    </div>
  )
}

function MenuRow<Action extends string>(props: { item: MenuItem<Action>; onAct: (action: Action) => void }): JSX.Element {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={props.item.disabled}
      data-focus={props.item.focus ? '' : undefined}
      class={`flex h-7 w-full items-center gap-4 rounded-ui px-2.5 text-left hover:bg-hover focus:bg-hover focus:outline-none disabled:pointer-events-none disabled:opacity-40 ${
        props.item.danger ? 'text-failed' : 'text-text'
      }`}
      onClick={() => props.onAct(props.item.act)}
    >
      <span class="flex-1">{props.item.label}</span>
      <Show when={props.item.hint}>
        <span class="text-meta text-muted">{props.item.hint}</span>
      </Show>
    </button>
  )
}
