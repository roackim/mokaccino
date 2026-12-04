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
        class="mx-auto max-w-[860px] rounded-box border border-attention/70 bg-panel p-4 shadow-xl shadow-black"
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
        <span class="flex items-center gap-1.5 self-center font-mono text-[13px] text-accent">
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

function Form(props: PendingProps & { form: Questions }) {
  // One empty answer per question, once: the form is new for each set of questions.
  const [answers, setAnswers] = createStore<Answers>(
    untrack(() => Object.fromEntries(props.form.items.map((item) => [item.id, { choices: [], text: '' }]))),
  )
  const send = () => {
    props.onAnswer(JSON.parse(JSON.stringify(answers)) as Answers)
    props.onDone()
  }
  const dismiss = () => {
    props.onAnswer(null)
    props.onDone()
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        send()
      }}
    >
      <div class="mb-2 text-[14px] text-attention">
        The agent asks you
      </div>
      <div class="flex flex-col gap-3">
        <For each={props.form.items}>
          {(item, index) => (
            <QuestionField
              question={item}
              first={index() === 0}
              choices={answers[item.id]?.choices ?? []}
              text={answers[item.id]?.text ?? ''}
              onChoices={(choices) => setAnswers(item.id, 'choices', choices)}
              onText={(text) => setAnswers(item.id, 'text', text)}
            />
          )}
        </For>
      </div>
      <div class="mt-3 flex gap-2">
        <button type="submit" class="button-primary">
          Send
        </button>
        <button type="button" class="button" onClick={dismiss}>
          Dismiss
        </button>
      </div>
    </form>
  )
}

function QuestionField(props: {
  question: Question
  first: boolean
  choices: string[]
  text: string
  onChoices: (choices: string[]) => void
  onText: (text: string) => void
}) {
  const toggle = (option: string) => {
    const picked = props.choices.includes(option)
    if (props.question.multiple) {
      props.onChoices(picked ? props.choices.filter((choice) => choice !== option) : [...props.choices, option])
    } else {
      props.onChoices(picked ? [] : [option])
    }
  }
  return (
    <fieldset class="flex flex-col gap-2">
      <legend class="mb-1 text-[15px]">{props.question.question}</legend>
      <Show when={props.question.options.length}>
        <div class="flex flex-wrap gap-2" role={props.question.multiple ? 'group' : 'radiogroup'}>
          <For each={props.question.options}>
            {(option, index) => (
              <button
                type="button"
                role={props.question.multiple ? 'checkbox' : 'radio'}
                aria-checked={props.choices.includes(option)}
                data-autofocus={props.first && index() === 0 ? '' : undefined}
                class={props.choices.includes(option) ? 'button-primary' : 'button'}
                onClick={() => toggle(option)}
              >
                {option}
              </button>
            )}
          </For>
        </div>
      </Show>
      <input
        class="field"
        data-autofocus={props.first && !props.question.options.length ? '' : undefined}
        placeholder={props.question.options.length ? 'Or write an answer' : 'Your answer'}
        value={props.text}
        onInput={(event) => props.onText(event.currentTarget.value)}
      />
    </fieldset>
  )
}
