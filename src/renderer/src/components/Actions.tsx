import { Check, Copy } from 'lucide-solid'
import { createContext, createSignal, Show, useContext, type JSX } from 'solid-js'
import type { PastedImage, Prefs } from '../../../core/events'

/** What the transcript's messages can do; given by the app around the transcript. */
export interface MessageActions {
  /** A turn runs: the history cannot change (no edit, no asking again). */
  busy: () => boolean
  /** The send keys of the settings, for the inline editor. */
  send: () => Prefs['send']
  /** Sends `text` (with `images`) in place of the user's message `id` (what followed it goes). */
  edit: (id: string, text: string, images: PastedImage[]) => void
  /** Asks the form whose first ask call is `call` again (its answer and what followed go). */
  redo: (call: string) => void
}

const Context = createContext<MessageActions>()

export const ActionsProvider = Context.Provider

export function useActions(): MessageActions | undefined {
  return useContext(Context)
}

/** A small icon button of a message's action row. */
export function ActionButton(props: { label: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
}

/** Copies `text()`; a check for a moment once done. */
export function CopyAction(props: { text: () => string; label?: string }) {
  const [copied, setCopied] = createSignal(false)
  return (
    <ActionButton
      label={props.label ?? 'Copy'}
      onClick={() => {
        void window.mokaccino.copy(props.text())
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      <Show when={copied()} fallback={<Copy size={14} />}>
        <Check size={14} class="text-done" />
      </Show>
    </ActionButton>
  )
}
