import { Image, Pencil } from 'lucide-solid'
import { createEffect, createSignal, For, Match, Show, Switch } from 'solid-js'
import type { ImageShown, PastedImage } from '../../../core/events'
import { fromShown, segments, toDraft, toSent } from '../images'
import { thoughtFor, type Item, type Part, type Transcript as Model } from '../transcript'
import { ActionButton, CopyAction, useActions } from './Actions'
import { attach, droppedImages, ImageArea, markerKey, pastedImages } from './ImageText'
import { showImage } from './Lightbox'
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
        {(item) => (
          <UserMessage text={item().text} images={item().images ?? []} id={item().id} compactedAfter={props.compactedAfter} />
        )}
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
function UserMessage(props: { text: string; images: ImageShown[]; id?: string; compactedAfter: () => boolean }) {
  const actions = useActions()
  const [editing, setEditing] = createSignal(false)
  const [draft, setDraft] = createSignal('')
  /** The editor's images: the message's own (those still at hand), then any pasted. */
  const [images, setImages] = createSignal<PastedImage[]>([])
  let area: HTMLTextAreaElement | undefined
  const canEdit = () => !!actions && !!props.id && !actions.busy()
  const add = (image: PastedImage) => setImages((list) => [...list, image])

  const open = () => {
    setDraft(toDraft(props.text))
    setImages(props.images.flatMap((image) => fromShown(image) ?? []))
    setEditing(true)
    queueMicrotask(() => {
      area?.focus()
      area?.setSelectionRange(area.value.length, area.value.length)
    })
  }
  const send = () => {
    const text = toSent(draft())
    if (!text.trim() || !props.id || !actions || actions.busy()) return
    if (props.compactedAfter() && !confirm('This message was compacted: editing it drops the summary, and the messages it summed up are sent again.')) return
    setEditing(false)
    const pasted = images().length > props.images.filter((image) => image.url).length
    if (text !== props.text || pasted) actions.edit(props.id, text, images())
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
        <div class="group/user relative mt-4 mb-3 flex flex-col items-end first:mt-0">
          {/* A chat bubble: its top right corner square, on the side it comes from. */}
          <div class="max-w-[85%] rounded-box rounded-tr-none bg-raised px-3.5 py-2 text-[15px] break-words whitespace-pre-wrap text-bright">
            <MessageText text={props.text} images={props.images} />
          </div>
          {/* Under the bubble, on hover, without moving what follows (as a reply's). */}
          <div class="absolute -right-1.5 -bottom-7 z-10 hidden group-focus-within/user:flex group-hover/user:flex">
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
      <div class="mt-4 mb-3 ml-auto flex w-[85%] flex-col gap-2 rounded-box rounded-tr-none border border-accent bg-raised p-3 first:mt-0">
        <ImageArea text={draft()} images={images()} area={() => area} textClass="text-[15px] text-bright">
        <textarea
          ref={(element) => (area = element)}
          aria-label="Edit the message"
          class="block max-h-[50vh] w-full resize-none bg-transparent text-[15px] text-bright focus:outline-none"
          value={draft()}
          onInput={(event) => setDraft(event.currentTarget.value)}
          onPaste={(event) => {
            const files = pastedImages(event)
            if (!files.length || !area) return
            event.preventDefault()
            attach(area, files, images(), add)
          }}
          onDragOver={(event) => {
            if (event.dataTransfer?.types.includes('Files')) event.preventDefault()
          }}
          onDrop={(event) => {
            const files = droppedImages(event)
            event.preventDefault()
            if (files.length && area) attach(area, files, images(), add)
          }}
          onKeyDown={(event) => {
            if (area && markerKey(event, area)) return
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
        </ImageArea>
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
              <span class="inline-flex items-center gap-1 rounded-ui border border-line px-1.5 align-middle text-[12px] text-muted">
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
