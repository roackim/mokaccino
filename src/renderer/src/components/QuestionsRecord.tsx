import { For } from 'solid-js'
import type { Answer } from '../../../core/events'
import type { Questions } from '../transcript'

/** The agent's questions at their place in the transcript, with the answers given. */
export function QuestionsRecord(props: { form: Questions }) {
  return (
    <div class={`rounded-ui border px-3 py-2 text-[14px] ${props.form.state === 'waiting' ? 'border-attention' : 'border-line'}`}>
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
