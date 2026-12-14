import { Check, TriangleAlert, X } from 'lucide-solid'
import { createEffect, createSignal, For, Match, on, onCleanup, Show, Switch, untrack } from 'solid-js'
import { createStore } from 'solid-js/store'
import type { Answers, Question } from '../../../shared'
import { callSummary, prettyArgs } from '../tools'
import type { Questions, Tool, Waiting } from '../transcript'
import { Diff } from './Diff'
import type { Answering } from './Input'
import { ToolIcon } from './ui/ToolIcon'
import { answerWords } from '../format'

export interface PendingProps {
  waiting: Waiting
  /** Whether the input holds a draft: typed into as the panel comes, the panel leaves the focus there. */
  draft: boolean
  onApprove: (call: string) => void
  onDeny: (call: string, reason: string) => void
  onAnswer: (answers: Answers | null) => void
  /** Gives the focus back to the input. */
  onDone: () => void
  /** Focuses the message input (which holds the current question's own answer). */
  focusInput: () => void
  /** The questions hand the message input their current answer (null: the input is the message again). */
  onAnswering: (binding: AnswerBinding | null) => void
}

/** The message input, as the current question's own answer. */
export interface AnswerBinding extends Answering {
  text: string
  setText: (text: string) => void
}

/**
 * What waits for the user, pinned above the input: a tool call to approve,
 * or the agent's questions. It takes the focus when it appears, and the
 * input becomes its own (a draft is set aside, back after); unless a draft
 * is being typed: then the keys stay the draft's (Enter must not answer),
 * until Tab or a click moves the focus here, or the draft is sent or cleared.
 */
export function Pending(props: PendingProps) {
  let panel: HTMLDivElement | undefined
  const key = () => (props.waiting.kind === 'approval' ? props.waiting.tool.id : props.waiting.form.items[0]?.id)
  /** The Review step: its buttons end the frame, the input is hidden. */
  const [review, setReview] = createSignal(false)
  /** A draft is being typed in the message input (focused, not empty). */
  const typing = () =>
    untrack(() => props.draft) && document.activeElement instanceof HTMLTextAreaElement && !panel?.contains(document.activeElement)
  /** The panel has the keys and the input; not while a draft is typed. */
  const [engaged, setEngaged] = createSignal(!typing())
  /** The input's binding the panel asked for last, given once engaged. */
  let held: AnswerBinding | null = null
  const answering = (binding: AnswerBinding | null) => {
    held = binding
    if (engaged()) props.onAnswering(binding)
  }
  const engage = () => {
    if (engaged()) return
    setEngaged(true)
    props.onAnswering(held)
  }
  /**
   * Focus come by a press (a button's mousedown): engaged only once the
   * press is over. Engaging swaps the input's draft for the panel's own
   * text, which may change its height and so move the panel: the release
   * then lands off the button, and the click never happens.
   */
  let pressing = false
  const engageAfterPress = () => {
    if (!pressing) return engage()
    window.addEventListener(
      'pointerup',
      () => {
        pressing = false
        // After the click the release makes.
        setTimeout(engage)
      },
      { once: true },
    )
  }
  createEffect(
    on(key, () => {
      if (typing()) {
        setEngaged(false)
        props.onAnswering(null)
      } else {
        engage()
        queueMicrotask(() => panel && focusFirst(panel, props.focusInput))
      }
    }),
  )
  // The draft sent or cleared: the panel takes over.
  createEffect(() => {
    if (!engaged() && !props.draft) {
      engage()
      queueMicrotask(() => panel && focusFirst(panel, props.focusInput))
    }
  })
  /** The panel and the input below are one frame (but on the questions' Review step). */
  const joined = () => !review()

  return (
    <div class={joined() ? 'px-4' : 'px-4 pb-2'}>
      <div
        ref={panel}
        data-pending
        tabIndex={-1}
        onPointerDown={() => (pressing = !engaged())}
        onFocusIn={engageAfterPress}
        class={`mx-auto chat-column border border-attention/70 bg-bg px-3.5 py-3 ${
          // The panel and the input below are one frame.
          joined() ? 'rounded-t-box border-b-0' : 'rounded-box'
        }`}
      >
        <Switch>
          <Match when={props.waiting.kind === 'approval' && props.waiting.tool}>
            {(tool) => <Approval tool={tool()} {...props} onAnswering={answering} />}
          </Match>
          <Match when={props.waiting.kind === 'questions' && props.waiting.form}>
            {(form) => (
              <Form
                form={form()}
                {...props}
                onAnswering={(binding) => {
                  setReview(!!binding?.readOnly)
                  answering(binding)
                }}
              />
            )}
          </Match>
        </Switch>
      </div>
    </div>
  )
}

/** Focuses the panel's first control; with none (a question without options), the input or else the panel. */
function focusFirst(panel: HTMLElement, input?: () => void): void {
  const first = panel.querySelector<HTMLElement>('[data-autofocus]')
  if (first) first.focus()
  else if (input) input()
  else panel.focus()
}

/**
 * A tool call to approve. The panel and the message input are one frame, as
 * for the questions: the input is "what to do instead", sent with a deny.
 * Keys: ← → ↑ move between the two; ↓ to the input.
 */
function Approval(props: PendingProps & { tool: Tool }) {
  const [instead, setInstead] = createSignal('')
  let approveButton!: HTMLButtonElement
  let denyButton!: HTMLButtonElement
  const approve = () => {
    props.onApprove(props.tool.id)
    props.onDone()
  }
  const deny = () => {
    props.onDeny(props.tool.id, instead().trim())
    props.onDone()
  }
  // The input is the reason a deny carries, while the call waits.
  createEffect(() => {
    const text = instead()
    props.onAnswering({
      text,
      setText: setInstead,
      placeholder: 'Or tell the agent what to do instead (Enter denies with it)',
      readOnly: false,
      onEnter: () => text.trim() && deny(),
      label: 'Deny',
      ready: !!text.trim(),
      onConfirm: deny,
      onUp: () => approveButton.focus(),
      deny: true,
    })
  })
  onCleanup(() => props.onAnswering(null))

  return (
    <div
      onKeyDown={(event) => {
        if (event.target instanceof HTMLTextAreaElement || event.ctrlKey || event.altKey || event.metaKey) return
        const on = document.activeElement
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp'].includes(event.key)) {
          ;(on === approveButton ? denyButton : approveButton).focus()
        } else if (event.key === 'ArrowDown') props.focusInput()
        else return
        event.preventDefault()
      }}
    >
      <div class="mb-2 flex items-baseline gap-2 text-ui">
        <span class="text-attention">Approve this tool call?</span>
        <span class="flex items-center gap-1.5 self-center font-mono text-label text-doing">
          <ToolIcon name={props.tool.name} class="text-muted" />
          {props.tool.name}
        </span>
      </div>
      <Show
        when={props.tool.diff}
        fallback={
          <pre class="max-h-64 overflow-auto rounded-ui border border-line bg-bg p-3 font-mono text-label whitespace-pre-wrap">
            {props.tool.name === 'bash' ? callSummary('bash', props.tool.args) : prettyArgs(props.tool.args)}
          </pre>
        }
      >
        <div class="max-h-80 overflow-auto">
          <Diff diff={props.tool.diff} />
        </div>
      </Show>
      <div class="mt-3 flex items-center gap-2">
        <button ref={approveButton} type="button" data-autofocus class="button-approve" onClick={approve}>
          Approve
        </button>
        <button ref={denyButton} type="button" class="button-deny" onClick={deny}>
          Deny
        </button>
        <span class="ml-auto text-small text-muted">← → to move · ↓ to say what to do instead</span>
      </div>
    </div>
  )
}

/**
 * The agent's questions, as moka shows them: one at a time, tabs along the
 * top (`Language · Colors · Send`), numbered options, and a last tab that
 * recaps the answers and sends them. Your own answer is the message input
 * under them (one frame): multi-line, Enter moves on.
 *
 * Keys: ↑ ↓ move (↓ past the options: the input), 1–9 or Enter pick (a
 * single-answer question then moves on), ← → change tabs.
 */
function Form(props: PendingProps & { form: Questions }) {
  // One empty answer per question, once: the form is new for each set of questions.
  const [answers, setAnswers] = createStore<Answers>(
    untrack(() => Object.fromEntries(props.form.items.map((item) => [item.id, { choices: [], text: '' }]))),
  )
  const items = () => props.form.items
  /** One question: no steps, no review; a pick (or Enter) answers it at once. */
  const single = () => items().length === 1
  /** The tab shown: a question's index, or `items().length` for Send. */
  const [tab, setTab] = createSignal(0)
  const onSend = () => tab() === items().length
  const go = (to: number) => setTab(Math.max(0, Math.min(single() ? 0 : items().length, to)))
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
  const focus = () => focusFirst(root, props.focusInput)
  // A new tab takes the focus (its options, else the input as its own answer, or Send).
  createEffect(on(tab, () => queueMicrotask(focus), { defer: true }))
  // The input is the current question's own answer while the questions are open.
  createEffect(() => {
    const item = items()[tab()]
    props.onAnswering({
      text: item ? (answers[item.id]?.text ?? '') : '',
      setText: (text) => item && setAnswers(item.id, 'text', text),
      placeholder: 'Your own answer…',
      readOnly: !item,
      onEnter: () => {
        if (!item) send()
        else if (!single()) go(tab() + 1)
        else if (answered(item)) send()
      },
      // The bar's button: on to the next question, or sends the only one (even unanswered: a click is meant).
      label: single() ? 'Send' : 'Next',
      ready: !!item && answered(item),
      onConfirm: () => (single() ? send() : go(tab() + 1)),
      onUp: focus,
    })
  })
  onCleanup(() => props.onAnswering(null))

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
      {/* Who asks, then the steps (several questions only), and ✕ to dismiss from anywhere. */}
      <div class="-mx-3.5 mb-2.5 flex items-center gap-x-1.5 border-b border-line px-3.5 pb-2 text-label">
        <ToolIcon name="ask" class="text-attention" />
        <span class="pr-1 font-medium text-attention">{single() ? 'Question' : 'Questions'}</span>
        <Show when={!single()}>
          <div role="tablist" aria-label="The agent's questions" class="flex min-w-0 flex-wrap items-center gap-x-1">
            <For each={[...items().map((item) => item.label || item.question), 'Review']}>
              {(label, index) => {
                const item = () => items()[index()]
                return (
                  <>
                    <span class="text-muted">·</span>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={tab() === index()}
                      class={`flex items-center gap-1 rounded-ui px-1 hover:bg-hover ${
                        tab() === index() ? 'text-bright' : item() && answered(item()!) ? 'text-text' : 'text-muted'
                      }`}
                      onClick={() => setTab(index())}
                    >
                      {label}
                      <Show when={item() && answered(item()!)}>
                        <Check size={12} class="text-attention" />
                      </Show>
                    </button>
                  </>
                )
              }}
            </For>
          </div>
        </Show>
        <button
          type="button"
          class="ml-auto flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
          title="Dismiss: answer nothing"
          aria-label="Dismiss the questions"
          onClick={dismiss}
        >
          <X size={14} />
        </button>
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
            onChoices={(choices) => setAnswers(item.id, 'choices', choices)}
            onNext={() => (single() ? send() : go(tab() + 1))}
            onDown={props.focusInput}
            onConfirm={() => (single() ? send() : go(tab() + 1))}
          />
        )}
      </Show>
    </div>
  )
}

function QuestionPage(props: {
  question: Question
  choices: string[]
  onChoices: (choices: string[]) => void
  /** The answer is given: on to the next tab. */
  onNext: () => void
  /** ↓ past the last option: to the input, the question's own answer. */
  onDown: () => void
  /** Done with this question: the next one, or sends the only one. */
  onConfirm: () => void
}) {
  const options = () => props.question.options
  const [cursor, setCursor] = createSignal(
    untrack(() => Math.max(0, props.question.options.findIndex((option) => props.choices.includes(option)))),
  )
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
      <p class="text-ui text-bright">{props.question.question}</p>
      <Show when={options().length}>
        <div
          role={props.question.multiple ? 'group' : 'radiogroup'}
          aria-label={props.question.question}
          tabIndex={0}
          data-autofocus
          class="flex flex-col rounded-ui focus:outline-none"
          onKeyDown={(event) => {
            // Ctrl+Enter: done with this question (as the bar's Next).
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
              event.preventDefault()
              props.onConfirm()
              return
            }
            if (event.ctrlKey || event.altKey || event.metaKey) return
            const number = Number(event.key)
            if (event.key === 'ArrowDown') {
              if (cursor() === options().length - 1) props.onDown()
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
                  class={`flex items-baseline gap-2 rounded-ui px-2 py-0.5 text-left text-ui hover:bg-hover ${
                    cursor() === index() ? 'text-attention' : chosen() ? 'text-bright' : 'text-text'
                  }`}
                  onMouseEnter={() => setCursor(index())}
                  onClick={() => pick(index())}
                >
                  <span class="w-5 shrink-0 text-right font-mono text-small text-muted">{index() + 1}.</span>
                  <Show when={props.question.multiple}>
                    <span
                      class={`flex size-4 shrink-0 items-center justify-center self-center rounded-[4px] border ${
                        chosen() ? 'border-attention bg-attention text-bg' : 'border-edge'
                      }`}
                    >
                      <Show when={chosen()}>
                        <Check size={12} stroke-width={3} />
                      </Show>
                    </span>
                  </Show>
                  <span class="flex-1">{option}</span>
                  <Show when={chosen() && !props.question.multiple}>
                    <Check size={14} class="self-center text-attention" />
                  </Show>
                </button>
              )
            }}
          </For>
        </div>
      </Show>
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
  const answer = (item: Question) => answerWords(props.answers[item.id])
  const unanswered = () => props.items.filter((item) => !answer(item))
  return (
    <div class="flex flex-col gap-2">
      <div class="flex flex-col">
        <For each={props.items}>
          {(item, index) => (
            <button
              type="button"
              class="flex items-baseline gap-3 rounded-ui px-2 py-0.5 text-left text-label hover:bg-hover"
              onClick={() => props.onPick(index())}
            >
              <span class="w-40 shrink-0 truncate text-text">{item.label || item.question}</span>
              <span class={answer(item) ? 'whitespace-pre-wrap text-bright' : 'text-muted italic'}>{answer(item) || 'no answer'}</span>
            </button>
          )}
        </For>
      </div>
      <Show when={unanswered().length}>
        <p role="alert" class="flex items-center gap-1.5 px-2 text-small text-attention">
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
        <button type="button" data-autofocus class="button-attention" onClick={() => props.onSend()}>
          {unanswered().length ? 'Send anyway' : 'Send'}
        </button>
      </div>
    </div>
  )
}
