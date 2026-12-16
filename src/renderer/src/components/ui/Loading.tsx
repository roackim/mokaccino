/**
 * Something is being read: a spinner in the middle of the room it will
 * take (a tab's body, a panel's list). It shows after `LATE` ms, so a
 * quick read flashes nothing.
 */
import { LoaderCircle } from 'lucide-solid'
import { createSignal, onCleanup, Show } from 'solid-js'

/** How long a read goes unseen (ms). */
const LATE = 150

export function Loading(props: { label?: string; class?: string }) {
  const [late, setLate] = createSignal(false)
  const timer = setTimeout(() => setLate(true), LATE)
  onCleanup(() => clearTimeout(timer))
  return (
    <div
      class={`flex min-h-24 w-full flex-1 items-center justify-center ${props.class ?? 'h-full'}`}
      role="status"
      aria-busy="true"
      aria-label={props.label ?? 'Reading'}
    >
      <Show when={late()}>
        <LoaderCircle size={22} class="animate-spin text-muted" />
      </Show>
    </div>
  )
}
