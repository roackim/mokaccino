import { Check, TriangleAlert } from 'lucide-solid'
import { createEffect, createSignal, For, Match, on, Show, Switch, untrack } from 'solid-js'
import { createStore } from 'solid-js/store'
import type { Answers, Question } from '../../../core/events'
import { callSummary, prettyArgs } from '../tools'
import type { Questions, Tool, Waiting } from '../transcript'
import { Diff } from './Diff'
import { ToolIcon } from './ToolLine'

export interface PendingProps {
  waiting: Waiting
  /** Whether the input holds a draft: the panel then leaves the focus there. */
  draft: boolean
  onApprove: (call: string) => void
  onDeny: (call: string, reason: string) => void
  onAnswer: (answers: Answers | null) => void
  /** Gives the focus back to the input. */
  onDone: () => void
}

/**
 * What waits for the user, pinned above the input: a tool call to approve,
 * or the agent's questions. It takes the focus when it appears, unless the
 * input holds a draft (then Tab in the input moves the focus here).
 */
export function Pending(props: PendingProps) {
  let panel!: HTMLDivElement
  const key = () => (props.waiting.kind === 'approval' ? props.waiting.tool.id : props.waiting.form.items[0]?.id)
  createEffect(
    on(key, () => {
      if (!props.draft) queueMicrotask(() => focusFirst(panel))
    }),
  )

  return (
    <div class="px-4 pb-2">
      <div
        ref={panel}
        id="pending"
        tabIndex={-1}
        class="mx-auto max-w-[860px] rounded-box border border-attention/70 bg-bg px-3.5 py-3"
      >
        <Switch>
          <Match when={props.waiting.kind === 'approval' && props.waiting.tool}>
            {(tool) => <Approval tool={tool()} {...props} />}
          </Match>
          <Match when={props.waiting.kind === 'questions' && props.waiting.form}>
            {(form) => <Form form={form()} {...props} />}
          </Match>
        </Switch>
      </div>
    </div>
  )
}

/** Focuses the panel's first control. */
function focusFirst(panel: HTMLElement): void {
  ;(panel.querySelector<HTMLElement>('[data-autofocus]') ?? panel).focus()
}

function Approval(props: PendingProps & { tool: Tool }) {
  const [reason, setReason] = createSignal('')
  const approve = () => {
    props.onApprove(props.tool.id)
    props.onDone()
  }
  const deny = () => {
    props.onDeny(props.tool.id, reason().trim())
    props.onDone()
  }

  return (
    <div
      onKeyDown={(event) => {
        // y / n act unless a text field has the focus.
        if (event.target instanceof HTMLInputElement || event.ctrlKey || event.altKey || event.metaKey) return
        if (event.key === 'y') approve()
        else if (event.key === 'n') deny()
        else return
        event.preventDefault()
      }}
    >
      <div class="mb-2 flex items-baseline gap-2 text-[14px]">
        <span class="text-attention">Approve this tool call?</span>
        <span class="flex items-center gap-1.5 self-center font-mono text-[13px] text-doing">
          <ToolIcon name={props.tool.name} class="text-muted" />
          {props.tool.name}
        </span>
      </div>
      <Show
        when={props.tool.diff}
        fallback={
          <pre class="max-h-64 overflow-auto rounded-ui border border-line bg-bg p-3 font-mono text-[13px] whitespace-pre-wrap">
            {props.tool.name === 'bash' ? callSummary('bash', props.tool.args) : prettyArgs(props.tool.args)}
          </pre>
        }
      >
        <div class="max-h-80 overflow-auto">
          <Diff diff={props.tool.diff} />
        </div>
      </Show>
      <div class="mt-3 flex items-center gap-2">
        <button type="button" data-autofocus class="button-primary" onClick={approve}>
          Approve <kbd>y</kbd>
        </button>
        <button type="button" class="button" onClick={deny}>
          Deny <kbd>n</kbd>
        </button>
        <input
          class="field ml-2 flex-1"
          placeholder="Reason for denying (optional; the agent reads it)"
          value={reason()}
          onInput={(event) => setReason(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              deny()
            }
          }}
        />
      </div>
    </div>
  )
}

/**
 * The agent's questions, as moka shows them: one at a time, tabs along the
 * top (`[Language] · Colors · Send`), numbered options, your own answer
 * under them, and a last tab that recaps the answers and sends them.
 *
 * Keys: ↑ ↓ move, 1–9 or Enter pick (a single-answer question then moves on),
 * ← → change tabs; in your own answer, Enter moves on.
 */
function Form(props: PendingProps & { form: Questions }) {
  // One empty answer per question, once: the form is new for each set of questions.
  const [answers, setAnswers] = createStore<Answers>(
    untrack(() => Object.fromEntries(props.form.items.map((item) => [item.id, { choices: [], text: '' }]))),
  )
  const items = () => props.form.items
  /** The tab shown: a question's index, or `items().length` for Send. */
  const [tab, setTab] = createSignal(0)
  const onSend = () => tab() === items().length
  const go = (to: number) => setTab(Math.max(0, Math.min(items().length, to)))
  const answered = (item: Question) => !!(answers[item.id]?.choices.length || answers[item.id]?.text.trim())
  const send = () => {
    props.onAnswer(JSON.parse(JSON.stringify(answers)) as Answers)
    props.onDone()
  }
  const dismiss = () => {
    props.onAnswer(null)
    props.onDone()
  }
  let root!: HTMLDivElement
  // A new tab takes the focus (its options, its own answer, or Send): keys never fall through to the input.
  createEffect(on(tab, () => queueMicrotask(() => focusFirst(root)), { defer: true }))

  return (
    <div
      ref={root}
      onKeyDown={(event) => {
        if (event.ctrlKey || event.altKey || event.metaKey) return
        // In your own answer, ← → move the cursor.
        if (event.target instanceof HTMLInputElement) return
        if (event.key === 'ArrowLeft') go(tab() - 1)
        else if (event.key === 'ArrowRight') go(tab() + 1)
        else return
        event.preventDefault()
      }}
    >
      <div role="tablist" aria-label="The agent's questions" class="mb-2 flex flex-wrap items-center gap-x-1 text-[13px]">
        <For each={[...items().map((item) => item.label || item.question), 'Send']}>
          {(label, index) => (
            <>
              <Show when={index() > 0}>
                <span class="text-muted">·</span>
              </Show>
              <button
                type="button"
                role="tab"
                aria-selected={tab() === index()}
                class={`rounded-ui px-1 hover:bg-hover ${
                  tab() === index()
                    ? 'font-medium text-attention'
                    : index() < items().length && answered(items()[index()]!)
                      ? 'text-text'
                      : 'text-muted'
                }`}
                onClick={() => setTab(index())}
              >
                {label}
              </button>
            </>
          )}
        </For>
      </div>
      <Show
        when={!onSend() && items()[tab()]}
        keyed
        fallback={<Recap items={items()} answers={answers} onPick={setTab} onSend={send} onDismiss={dismiss} />}
      >
        {(item) => (
          <QuestionPage
            question={item}
            choices={answers[item.id]?.choices ?? []}
            text={answers[item.id]?.text ?? ''}
            onChoices={(choices) => setAnswers(item.id, 'choices', choices)}
            onText={(text) => setAnswers(item.id, 'text', text)}
            onNext={() => go(tab() + 1)}
          />
        )}
      </Show>
    </div>
  )
}

function QuestionPage(props: {
  question: Question
  choices: string[]
  text: string
  onChoices: (choices: string[]) => void
  onText: (text: string) => void
  /** The answer is given: on to the next tab. */
  onNext: () => void
}) {
  const options = () => props.question.options
  const [cursor, setCursor] = createSignal(
    untrack(() => Math.max(0, props.question.options.findIndex((option) => props.choices.includes(option)))),
  )
  let own!: HTMLInputElement
  const pick = (index: number) => {
    const option = options()[index]
    if (option === undefined) return
    setCursor(index)
    const picked = props.choices.includes(option)
    if (props.question.multiple) {
      props.onChoices(picked ? props.choices.filter((choice) => choice !== option) : [...props.choices, option])
    } else {
      props.onChoices([option])
      props.onNext()
    }
  }

  return (
    <div class="flex flex-col gap-1.5">
      <p class="text-[14.5px] text-bright">{props.question.question}</p>
      <Show when={options().length}>
        <div
          role={props.question.multiple ? 'group' : 'radiogroup'}
          aria-label={props.question.question}
          tabIndex={0}
          data-autofocus
          class="flex flex-col rounded-ui focus:outline-none"
          onKeyDown={(event) => {
            if (event.ctrlKey || event.altKey || event.metaKey) return
            const number = Number(event.key)
            if (event.key === 'ArrowDown') {
              if (cursor() === options().length - 1) own.focus()
              else setCursor(cursor() + 1)
            } else if (event.key === 'ArrowUp') setCursor(Math.max(0, cursor() - 1))
            else if (event.key === 'Enter' || event.key === ' ') pick(cursor())
            else if (Number.isInteger(number) && number >= 1 && number <= options().length) pick(number - 1)
            else return
            event.preventDefault()
          }}
        >
          <For each={options()}>
            {(option, index) => {
              const chosen = () => props.choices.includes(option)
              return (
                <button
                  type="button"
                  tabIndex={-1}
                  role={props.question.multiple ? 'checkbox' : 'radio'}
                  aria-checked={chosen()}
                  class={`flex items-baseline gap-2 rounded-ui px-2 py-0.5 text-left text-[14px] hover:bg-hover ${
                    cursor() === index() ? 'text-attention' : chosen() ? 'text-bright' : 'text-text'
                  }`}
                  onMouseEnter={() => setCursor(index())}
                  onClick={() => pick(index())}
                >
                  <span class="w-5 shrink-0 text-right font-mono text-[12.5px] text-muted">{index() + 1}.</span>
                  <Show when={props.question.multiple}>
                    <span
                      class={`flex size-4 shrink-0 items-center justify-center self-center rounded-[4px] border ${
                        chosen() ? 'border-accent bg-accent text-bg' : 'border-edge'
                      }`}
                    >
                      <Show when={chosen()}>
                        <Check size={12} stroke-width={3} />
                      </Show>
                    </span>
                  </Show>
                  <span class="flex-1">{option}</span>
                  <Show when={chosen() && !props.question.multiple}>
                    <Check size={14} class="self-center text-done" />
                  </Show>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
      <input
        ref={own}
        class="field"
        data-autofocus={options().length ? undefined : ''}
        placeholder="Your own answer…"
        value={props.text}
        onInput={(event) => props.onText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            props.onNext()
          } else if (event.key === 'ArrowUp' && options().length) {
            event.preventDefault()
            setCursor(options().length - 1)
            ;(event.currentTarget.parentElement?.querySelector('[data-autofocus]') as HTMLElement | null)?.focus()
          }
        }}
      />
    </div>
  )
}

/** The last tab: each question and its answer (a click goes back to it), then Send. */
function Recap(props: {
  items: Question[]
  answers: Answers
  onPick: (tab: number) => void
  onSend: () => void
  onDismiss: () => void
}) {
  const answer = (item: Question) =>
    [...(props.answers[item.id]?.choices ?? []), props.answers[item.id]?.text.trim() ?? ''].filter(Boolean).join(', ')
  const unanswered = () => props.items.filter((item) => !answer(item))
  return (
    <div class="flex flex-col gap-2">
      <div class="flex flex-col">
        <For each={props.items}>
          {(item, index) => (
            <button
              type="button"
              class="flex items-baseline gap-3 rounded-ui px-2 py-0.5 text-left text-[13.5px] hover:bg-hover"
              onClick={() => props.onPick(index())}
            >
              <span class="w-40 shrink-0 truncate text-muted">{item.label || item.question}</span>
              <span class={answer(item) ? 'text-bright' : 'text-muted italic'}>{answer(item) || 'no answer'}</span>
            </button>
          )}
        </For>
      </div>
      <Show when={unanswered().length}>
        <p role="alert" class="flex items-center gap-1.5 px-2 text-[12.5px] text-attention">
          <TriangleAlert size={13} class="shrink-0" />
          {unanswered().length === 1
            ? '1 question is not answered: the agent will be told it was left unanswered.'
            : `${unanswered().length} questions are not answered: the agent will be told they were left unanswered.`}
        </p>
      </Show>
      {/* Send where the eye ends, as the message input's. */}
      <div class="flex justify-end gap-2">
        <button type="button" class="button" onClick={() => props.onDismiss()}>
          Dismiss
        </button>
        <button type="button" data-autofocus class="button-primary" onClick={() => props.onSend()}>
          {unanswered().length ? 'Send anyway' : 'Send'}
        </button>
      </div>
    </div>
  )
}
