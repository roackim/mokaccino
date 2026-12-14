import { Image, Pencil } from 'lucide-solid'
import { For, Match, Show, Switch } from 'solid-js'
import type { ImageShown } from '../../../shared'
import { segments } from '../images'
import { thoughtFor, type Item, type Part, type Transcript as Model } from '../transcript'
import { ActionBar, ActionButton, CopyAction, useActions } from './Actions'
import { showImage } from './Lightbox'
import { Markdown } from './Markdown'
import { QuestionsRecord } from './QuestionsRecord'
import { ThinkingLine } from './ThinkingLine'
import { ToolLine } from './ToolLine'

/**
 * The session's transcript; `running`: the last reply may still stream.
 * `cut`: a message being edited: it and what follows are not shown (sending drops them).
 */
export function Transcript(props: { transcript: Model; running: boolean; cut?: string }) {
  const items = () => {
    const all = props.transcript.items
    const at = props.cut ? all.findIndex((item) => item.kind === 'user' && item.id === props.cut) : -1
    return at < 0 ? all : all.slice(0, at)
  }
  const last = () => props.transcript.items.at(-1)
  const actions = useActions()
  /** Inline code in a reply that names a file of the project: a link to it (checked on hover). */
  const pathIn = (target: EventTarget | null): HTMLElement | undefined => {
    const code = (target as HTMLElement | null)?.closest?.('.markdown code')
    return code instanceof HTMLElement && !code.closest('pre') ? code : undefined
  }
  const linkable = (code: HTMLElement) => (code.textContent ?? '').trim().replace(/:\d+(:\d+)?$/, '')
  return (
    <div
      class="mx-auto flex chat-column flex-col gap-0.5 px-6 pt-8 pb-6"
      onMouseOver={(event) => {
        const code = pathIn(event.target)
        if (!code || code.dataset['file'] !== undefined || !actions?.isFile) return
        const path = linkable(code)
        code.dataset['file'] = ''
        if (/^[\w.@~/-][\w.@~/ -]*$/.test(path) && /[./]/.test(path))
          void actions.isFile(path).then((found) => {
            if (!found) return
            code.dataset['file'] = path
            code.classList.add('file-link')
            code.title = `Open ${path}`
          })
      }}
      onClick={(event) => {
        const code = pathIn(event.target)
        if (code?.dataset['file']) actions?.openFile?.(code.dataset['file'])
      }}
    >
      <For each={items()}>{(item) => <Entry item={item} streaming={props.running && item === last()} />}</For>
    </div>
  )
}

function Entry(props: { item: Item; streaming: boolean }) {
  return (
    <Switch>
      <Match when={props.item.kind === 'user' && props.item}>
        {(item) => (
          <UserMessage text={item().text} images={item().images ?? []} id={item().id} />
        )}
      </Match>
      <Match when={props.item.kind === 'assistant' && props.item}>
        {(item) => <Reply parts={item().parts} streaming={props.streaming} />}
      </Match>
      <Match when={props.item.kind === 'notice' && props.item}>
        {(item) => (
          <div class={`text-label ${item().level === 'error' ? 'text-failed' : 'text-muted'}`}>{item().text}</div>
        )}
      </Match>
      <Match when={props.item.kind === 'background' && props.item}>
        {(item) => <div class="text-label text-muted">{item().label}</div>}
      </Match>
      <Match when={props.item.kind === 'compaction' && props.item}>
        {(item) => (
          <div class="text-label text-muted">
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
                <div class="group/reply relative my-3 text-chat">
                  <Markdown text={text().text} streaming={props.streaming && part === lastPart()} />
                  {/*
                    Copy, on hover, at its end's right (clear of a code block's own copy, at the top):
                    past the screen's bottom, it stays at the bottom of the view, so a long reply never
                    needs scrolling back to copy.
                  */}
                  <Show when={!(props.streaming && part === lastPart())}>
                    <div class="pointer-events-none sticky bottom-10 flex h-0 justify-end">
                      <div class="pointer-events-auto hidden -translate-y-full rounded-ui bg-bg group-hover/reply:flex">
                        <CopyAction text={() => text().text} label="Copy the reply (markdown)" />
                      </div>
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
 * turns, once moka has its id): the message goes to the message input, what
 * follows is hidden; sending cuts the conversation back to it.
 */
function UserMessage(props: { text: string; images: ImageShown[]; id?: string }) {
  const actions = useActions()
  const canEdit = () => !!actions && !!props.id && !actions.busy()
  return (
    <div class="group/user relative mt-4 mb-3 flex flex-col items-end first:mt-0" data-user-message>
      {/* A chat bubble: its top right corner square, on the side it comes from. */}
      <div class="relative max-w-[85%] rounded-box rounded-tr-none bg-raised px-3.5 py-2 text-chat break-words whitespace-pre-wrap text-bright">
        <MessageText text={props.text} images={props.images} />
        {/* On hover, left of the bubble, in the empty space beside it. */}
        <ActionBar class="top-0.5 right-full mr-2 hidden group-hover/user:flex group-has-[:focus-visible]/user:flex">
          <CopyAction text={() => props.text} label="Copy the message" />
          <Show when={canEdit()}>
            <ActionButton label="Edit in the message box" onClick={() => actions!.edit(props.id!)}>
              <Pencil size={14} />
            </ActionButton>
          </Show>
        </ActionBar>
      </div>
    </div>
  )
}

/** A sent message's text, its images where their markers are (a click shows one at full size). */
function MessageText(props: { text: string; images: ImageShown[] }) {
  return (
    <For each={segments(props.text)}>
      {(part) => {
        if (!('n' in part)) return part.text
        const found = () => props.images.find((item) => item.n === part.n)
        return (
          <Show
            when={found()?.url ? found() : undefined}
            fallback={
              <span class="inline-flex items-center gap-1 rounded-ui border border-line px-1.5 align-middle text-small text-muted">
                <Image size={12} />
                {found() ? `image #${part.n} is gone` : part.text}
              </span>
            }
          >
            {(image) => (
              <button
                type="button"
                title={`${image().name} (click to enlarge)`}
                aria-label={`Image #${part.n}: ${image().name}, enlarge`}
                class="my-1 inline-block cursor-zoom-in align-middle"
                onClick={() => showImage(image().url, image().name)}
              >
                <img
                  src={image().url}
                  alt={image().name}
                  class="block max-h-40 max-w-60 rounded-ui border border-line object-contain"
                />
              </button>
            )}
          </Show>
        )
      }}
    </For>
  )
}
