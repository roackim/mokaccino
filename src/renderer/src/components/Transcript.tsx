import { Pencil } from 'lucide-solid'
import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js'
import { thoughtFor, type Item, type Part, type Transcript as Model } from '../transcript'
import { ActionButton, CopyAction, useActions } from './Actions'
import { Markdown } from './Markdown'
import { QuestionsRecord } from './QuestionsRecord'
import { ThinkingLine } from './ThinkingLine'
import { ToolLine } from './ToolLine'

/** The session's transcript; `running`: the last reply may still stream. */
export function Transcript(props: { transcript: Model; running: boolean }) {
  const last = () => props.transcript.items.at(-1)
  return (
    <div class="mx-auto flex max-w-[860px] flex-col gap-0.5 px-6 pt-8 pb-6">
      <For each={props.transcript.items}>
        {(item, index) => (
          <Entry
            item={item}
            streaming={props.running && item === last()}
            // Editing a message before a compaction drops the summary: the edit asks first.
            compactedAfter={() => props.transcript.items.slice(index() + 1).some((later) => later.kind === 'compaction')}
          />
        )}
      </For>
    </div>
  )
}

function Entry(props: { item: Item; streaming: boolean; compactedAfter: () => boolean }) {
  return (
    <Switch>
      <Match when={props.item.kind === 'user' && props.item}>
        {(item) => <UserMessage text={item().text} id={item().id} compactedAfter={props.compactedAfter} />}
      </Match>
      <Match when={props.item.kind === 'assistant' && props.item}>
        {(item) => <Reply parts={item().parts} streaming={props.streaming} />}
      </Match>
      <Match when={props.item.kind === 'notice' && props.item}>
        {(item) => (
          <div class={`text-[13px] ${item().level === 'error' ? 'text-failed' : 'text-muted'}`}>{item().text}</div>
        )}
      </Match>
      <Match when={props.item.kind === 'background' && props.item}>
        {(item) => <div class="text-[13px] text-muted">{item().label}</div>}
      </Match>
      <Match when={props.item.kind === 'compaction' && props.item}>
        {(item) => (
          <div class="text-[13px] text-muted">
            {item().state === 'running' ? 'compacting…' : item().state === 'done' ? 'compacted' : 'compaction failed'}
          </div>
        )}
      </Match>
    </Switch>
  )
}

/**
 * A reply: its thinking, text and tool calls, in order; the prose stands apart
 * from the lines around it. Its parts are drawn directly in the transcript's
 * column, no wrapper: a run of lines joins into one trail across replies.
 */
function Reply(props: { parts: Part[]; streaming: boolean }) {
  const lastPart = () => props.parts.at(-1)
  return (
    <For each={props.parts}>
        {(part) => (
          <Switch>
            {/* A thinking with nothing to read (a model that only says it thought) is not drawn, once over. */}
            <Match when={part.kind === 'thinking' && (!!part.text.trim() || thoughtFor(part) === null) && part}>
              {(thinking) => <ThinkingLine part={thinking()} />}
            </Match>
            <Match when={part.kind === 'text' && part}>
              {(text) => (
                <div class="group/reply relative my-3 text-[15px]">
                  <Markdown text={text().text} streaming={props.streaming && part === lastPart()} />
                  {/* Under the text, on hover, without moving what follows. */}
                  <Show when={!(props.streaming && part === lastPart())}>
                    <div class="absolute -bottom-7 -left-1.5 z-10 hidden group-hover/reply:flex">
                      <CopyAction text={() => text().text} label="Copy the reply (markdown)" />
                    </div>
                  </Show>
                </div>
              )}
            </Match>
            {/* An ask call is drawn by its questions. */}
            <Match when={part.kind === 'tool' && part.name !== 'ask' && part}>
              {(tool) => <ToolLine tool={tool()} />}
            </Match>
            <Match when={part.kind === 'questions' && part}>{(form) => <QuestionsRecord form={form()} />}</Match>
          </Switch>
        )}
    </For>
  )
}

/**
 * A message the user sent, on the right. On hover: copy, and edit (between
 * turns, once moka has its id): the bubble becomes an editor; sending cuts
 * the conversation back to it (what followed goes) and sends the new text.
 */
function UserMessage(props: { text: string; id?: string; compactedAfter: () => boolean }) {
  const actions = useActions()
  const [editing, setEditing] = createSignal(false)
  const [draft, setDraft] = createSignal('')
  let area: HTMLTextAreaElement | undefined
  const canEdit = () => !!actions && !!props.id && !actions.busy()

  const open = () => {
    setDraft(props.text)
    setEditing(true)
    queueMicrotask(() => {
      area?.focus()
      area?.setSelectionRange(area.value.length, area.value.length)
    })
  }
  const send = () => {
    const text = draft()
    if (!text.trim() || !props.id || !actions || actions.busy()) return
    if (props.compactedAfter() && !confirm('This message was compacted: editing it drops the summary, and the messages it summed up are sent again.')) return
    setEditing(false)
    if (text !== props.text) actions.edit(props.id, text)
  }
  // The editor fits its text.
  createEffect(() => {
    draft()
    if (!area) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight, window.innerHeight * 0.5)}px`
  })

  return (
    <Show
      when={editing()}
      fallback={
        <div class="group/user mt-6 mb-3 flex flex-col items-end first:mt-0">
          <div class="max-w-[85%] rounded-box bg-raised px-4 py-2.5 text-[15px] whitespace-pre-wrap text-bright">{props.text}</div>
          <div class="invisible mt-0.5 -mr-1.5 flex group-hover/user:visible group-focus-within/user:visible">
            <CopyAction text={() => props.text} label="Copy the message" />
            <Show when={canEdit()}>
              <ActionButton label="Edit: what follows goes, the new text is sent" onClick={open}>
                <Pencil size={14} />
              </ActionButton>
            </Show>
          </div>
        </div>
      }
    >
      <div class="mt-6 mb-3 ml-auto flex w-[85%] flex-col gap-2 rounded-box border border-accent bg-raised p-3 first:mt-0">
        <textarea
          ref={(element) => (area = element)}
          aria-label="Edit the message"
          class="max-h-[50vh] w-full resize-none bg-transparent text-[15px] text-bright focus:outline-none"
          value={draft()}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              setEditing(false)
              return
            }
            if (event.key !== 'Enter' || event.isComposing) return
            const mode = actions?.send() ?? 'enter'
            if (mode === 'alt-enter' && event.altKey) {
              event.preventDefault()
              document.execCommand('insertText', false, '\n')
              return
            }
            const sends = mode === 'ctrl-enter' ? event.ctrlKey || event.metaKey : !event.shiftKey
            if (sends) {
              event.preventDefault()
              send()
            }
          }}
        />
        <div class="flex items-center gap-2 text-[12px]">
          <span class="text-muted">Sending drops everything after this message.</span>
          <span class="flex-1" />
          <button type="button" class="button" onClick={() => setEditing(false)}>
            Cancel
          </button>
          <button type="button" class="button-primary" disabled={!draft().trim()} onClick={send}>
            Send
          </button>
        </div>
      </div>
    </Show>
  )
}
