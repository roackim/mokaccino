import { createSignal, onCleanup, onMount, Show } from 'solid-js'

const [open, setOpen] = createSignal<{ url: string; name: string }>()

/** Shows an image at full size, over the window. */
export function showImage(url: string, name: string): void {
  setOpen({ url, name })
}

/** The full-size image, once in the app: a click or Esc closes it. */
export function Lightbox() {
  return (
    <Show when={open()}>
      {(image) => {
        const close = (event: KeyboardEvent) => {
          if (event.key !== 'Escape') return
          event.preventDefault()
          event.stopPropagation()
          setOpen(undefined)
        }
        onMount(() => window.addEventListener('keydown', close, true))
        onCleanup(() => window.removeEventListener('keydown', close, true))
        return (
          <div
            role="dialog"
            aria-label={image().name}
            class="pop fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-bg/85 p-8 backdrop-blur-sm"
            onClick={() => setOpen(undefined)}
          >
            <img
              src={image().url}
              alt={image().name}
              class="max-h-full max-w-full rounded-ui border border-line object-contain"
            />
          </div>
        )
      }}
    </Show>
  )
}
