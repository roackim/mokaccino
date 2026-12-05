import { RotateCcw } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { Answer } from '../../../core/events'
import type { Questions } from '../transcript'
import { ActionButton, useActions } from './Actions'

/**
 * The agent's questions at their place in the transcript, with the answers
 * given. Answered, between turns: "ask again" on hover (the answer and what
 * followed go; the form comes back).
 */
export function QuestionsRecord(props: { form: Questions }) {
  const actions = useActions()
  const canRedo = () => !!actions && !actions.busy() && props.form.state !== 'waiting' && !!props.form.items[0]
  return (
    <div class={`group/form relative rounded-ui border px-3 py-2 pr-10 text-[14px] ${props.form.state === 'waiting' ? 'border-attention' : 'border-line'}`}>
      <Show when={canRedo()}>
        <div class="absolute top-1 right-1 hidden group-hover/form:flex">
          <ActionButton
            label="Ask again: this answer and what followed go"
            onClick={() => actions!.redo(props.form.items[0]!.id)}
          >
            <RotateCcw size={14} />
          </ActionButton>
        </div>
      </Show>
      <For each={props.form.items}>
        {(item) => (
          <div class="flex flex-wrap gap-x-2">
            <span class="text-muted">?</span>
            <span>{item.question}</span>
            <span class={props.form.state === 'waiting' ? 'text-attention' : 'text-muted'}>
              → {answerText(props.form, item.id)}
            </span>
          </div>
        )}
      </For>
    </div>
  )
}

function answerText(form: Questions, id: string): string {
  if (form.state === 'dismissed') return 'dismissed'
  if (!(id in form.answers)) return form.state === 'waiting' ? 'waiting for your answer' : 'not answered'
  return summary(form.answers[id] ?? null)
}

export function summary(answer: Answer | null): string {
  const parts = [...(answer?.choices ?? []), answer?.text.trim() ?? ''].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no answer'
}
