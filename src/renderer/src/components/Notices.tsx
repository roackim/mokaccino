/**
 * The window's notices (what failed, at the bottom) and its question (an
 * in-app confirm): notices.ts says them. Also `Guarded`: a part of the
 * window that throws shows its error there, the rest goes on.
 */
import { X } from 'lucide-solid'
import { ErrorBoundary, For, onMount, Show, type JSX } from 'solid-js'
import { dismiss, errorText, notices, question, type Question } from '../notices'
import { api } from '../api'

export function Notices() {
  return (
    <>
      <div class="pointer-events-none fixed right-4 bottom-4 z-50 flex max-w-[480px] flex-col items-end gap-2">
        <For each={notices()}>
          {(notice) => (
            <div role="alert" class="pop pointer-events-auto flex items-start gap-3 rounded-box border border-failed/40 bg-panel px-4 py-2.5 text-small text-failed shadow-xl">
              <span class="min-w-0 flex-1 break-words">{notice.text}</span>
              <button type="button" aria-label="Close the notice" class="shrink-0 text-muted hover:text-text" onClick={() => dismiss(notice.id)}>
                <X size={14} />
              </button>
            </div>
          )}
        </For>
      </div>
      <Show when={question()}>{(asked) => <Ask question={asked()} />}</Show>
    </>
  )
}

function Ask(props: { question: Question }) {
  let yes!: HTMLButtonElement
  onMount(() => yes.focus())
  return (
    <div
      class="pop fixed inset-0 z-40 flex items-center justify-center bg-bg/85 p-8 backdrop-blur-sm"
      onClick={(event) => event.target === event.currentTarget && props.question.answer(false)}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        event.preventDefault()
        event.stopPropagation()
        props.question.answer(false)
      }}
    >
      <div role="alertdialog" aria-labelledby="ask-question" class="flex w-[420px] max-w-full flex-col gap-4 rounded-box border border-edge bg-panel p-5 text-ui shadow-xl">
        <p id="ask-question" class="text-text">
          {props.question.text}
        </p>
        <div class="flex justify-end gap-2">
          <button type="button" class="button" onClick={() => props.question.answer(false)}>
            Cancel
          </button>
          <button type="button" class="button-primary" ref={yes} onClick={() => props.question.answer(true)}>
            {props.question.yes}
          </button>
        </div>
      </div>
    </div>
  )
}

/** `children`, or, when they throw, what went wrong (and a way to try again). */
export function Guarded(props: { what: string; children: JSX.Element }) {
  return (
    <ErrorBoundary
      fallback={(error: unknown, reset) => {
        void api.log(props.what, error instanceof Error ? (error.stack ?? error.message) : String(error)).catch(() => undefined)
        return (
        <div role="alert" class="flex flex-col items-start gap-2 p-6 text-small text-failed">
          <p>
            {props.what} could not be shown: {errorText(error)}
          </p>
          <button type="button" class="button" onClick={reset}>
            Try again
          </button>
        </div>
        )
      }}
    >
      {props.children}
    </ErrorBoundary>
  )
}
