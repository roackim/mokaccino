import { Check, Copy } from 'lucide-solid'
import { createContext, createSignal, Show, useContext, type JSX } from 'solid-js'
import { api } from '../api'

/** What the transcript's messages can do; given by the app around the transcript. */
export interface MessageActions {
  /** A turn runs: the history cannot change (no edit, no asking again). */
  busy: () => boolean
  /** Edits the user's message `id` in the message input (what follows is hidden until sent or cancelled). */
  edit: (id: string) => void
  /** Asks the form whose first ask call is `call` again (its answer and what followed go). */
  redo: (call: string) => void
  /** Opens a file of the project as a view (a path as the agent wrote it: relative or absolute). */
  openFile?: (path: string) => void
  /** Whether `path` (as the agent wrote it) names a file of the project. */
  isFile?: (path: string) => Promise<boolean>
}

const Context = createContext<MessageActions>()

export const ActionsProvider = Context.Provider

export function useActions(): MessageActions | undefined {
  return useContext(Context)
}

/**
 * A message's actions, on hover: a small floating bar with its own
 * background and border, so it never mixes with what it lies over and
 * nothing moves. `class` places it and says when it shows (its group's
 * hover, e.g. `hidden group-hover/reply:flex -top-3.5 right-0`).
 */
export function ActionBar(props: { class: string; children: JSX.Element }) {
  return (
    <div class={`absolute z-10 items-center gap-0.5 rounded-ui border border-edge bg-panel p-0.5 shadow-lg ${props.class}`}>
      {props.children}
    </div>
  )
}

/** A small icon button of a message's action bar. */
export function ActionButton(props: { label: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class="flex size-6 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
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
        void api.copy(props.text())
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
