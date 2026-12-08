import { RotateCcw } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { Answer } from '../../../core/events'
import type { Questions } from '../transcript'
import { ActionBar, ActionButton, useActions } from './Actions'
import { ToolIcon } from './ToolLine'

/**
 * The agent's questions at their place in the transcript, one line each on
 * the trail (as tool lines), the answer on the right. Answered, between
 * turns: "ask again" on hover (the answer and what followed go; the form
 * comes back).
 */
export function QuestionsRecord(props: { form: Questions }) {
  const actions = useActions()
  const canRedo = () => !!actions && !actions.busy() && props.form.state !== 'waiting' && !!props.form.items[0]
  /** moka's rule, as a tool line: waiting is attention, answered green, dismissed muted. */
  const tone = (id: string) =>
    props.form.state === 'waiting'
      ? 'text-attention'
      : props.form.state === 'dismissed' || !(id in props.form.answers)
        ? 'text-muted'
        : 'text-done'
  return (
    <div class="group/form relative">
      <For each={props.form.items}>
        {(item) => (
          <div class="trail text-label">
            <div class="flex min-w-0 items-center gap-2 py-1">
              <span class="trail-icon">
                <ToolIcon name="ask" class={tone(item.id)} />
              </span>
              <span class="min-w-0 truncate text-text" title={item.question}>
                {item.question}
              </span>
              <span
                class={`ml-auto shrink-0 pl-3 text-small ${
                  props.form.state === 'waiting' ? 'text-attention' : tone(item.id) === 'text-done' ? 'text-bright' : 'text-muted'
                }`}
              >
                {answerText(props.form, item.id)}
              </span>
            </div>
          </div>
        )}
      </For>
      <Show when={canRedo()}>
        <ActionBar class="-top-3.5 right-0 hidden group-hover/form:flex">
          <ActionButton
            label="Ask again: this answer and what followed go"
            onClick={() => actions!.redo(props.form.items[0]!.id)}
          >
            <RotateCcw size={14} />
          </ActionButton>
        </ActionBar>
      </Show>
    </div>
  )
}

function answerText(form: Questions, id: string): string {
  if (form.state === 'dismissed') return 'dismissed'
  if (!(id in form.answers)) return form.state === 'waiting' ? 'waiting for you' : 'not answered'
  return summary(form.answers[id] ?? null)
}

export function summary(answer: Answer | null): string {
  const parts = [...(answer?.choices ?? []), answer?.text.trim() ?? ''].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no answer'
}
