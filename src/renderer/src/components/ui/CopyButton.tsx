/** A button that copies a text; a check for a moment once done. */
import { Check, Copy } from 'lucide-solid'
import { createSignal, Show } from 'solid-js'
import { api } from '../../api'

export function CopyButton(props: {
  text: string | (() => string)
  label: string
  /** Its look (an action bar's small square by default). */
  class?: string
  size?: number
}) {
  const [copied, setCopied] = createSignal(false)
  const size = () => props.size ?? 13
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class={props.class ?? 'flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright'}
      onClick={() => {
        void api.copy(typeof props.text === 'function' ? props.text() : props.text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      <Show when={copied()} fallback={<Copy size={size()} />}>
        <Check size={size()} class="text-done" />
      </Show>
    </button>
  )
}
