import { Clock } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { Queued } from '../transcript'

/**
 * Messages sent while a turn runs, not read by the agent yet: above the
 * input, apart from the conversation (dashed), in order. moka gives each to
 * the agent at its next step, or runs it as the next turn. "Send now" stops
 * the current step: the first one then starts a turn at once (an approval
 * still waiting is cancelled), the others after it.
 */
export function QueuedMessages(props: { queued: Queued[]; waiting: boolean; onSendNow: () => void }) {
  return (
    <div class="px-4 pb-2">
      <div class="mx-auto flex max-w-[860px] flex-col gap-1.5">
        <For each={props.queued}>
          {(message, index) => (
            <div class="flex items-start gap-2.5 rounded-box border border-dashed border-edge px-3 py-2" role="status">
              <Clock size={14} class="mt-0.5 shrink-0 text-muted" />
              <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                <div class="text-small text-muted">
                  Queued{props.queued.length > 1 ? ` (${index() + 1} of ${props.queued.length})` : ''} ·{' '}
                  {props.waiting ? 'read once you answer above' : "read by the agent after its current step"}
                </div>
                <div class="line-clamp-3 text-label whitespace-pre-wrap text-text">{message.text}</div>
                <Show when={message.images?.length}>
                  <div class="text-small text-muted">
                    + {message.images!.length} image{message.images!.length > 1 ? 's' : ''}
                  </div>
                </Show>
              </div>
              <Show when={index() === 0}>
                <button
                  type="button"
                  class="button h-7 shrink-0"
                  title={`Stop the agent's current step: ${props.queued.length > 1 ? 'these messages start' : 'this message starts'} a new turn right away${props.waiting ? ' (the approval waiting is cancelled)' : ''}`}
                  onClick={() => props.onSendNow()}
                >
                  Send now
                </button>
              </Show>
            </div>
          )}
        </For>
      </div>
    </div>
  )
}
