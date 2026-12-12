import { CornerDownLeft, File, Folder, Square } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, Show, type JSX } from 'solid-js'
import type { PastedImage } from '../../../shared'
import { toSent } from '../images'
import { dropMention, insertMention, mentionAt, PATH_DRAG, rank, unmention } from '../mentions'
import { attach, droppedImages, ImageArea, markerKey, pastedImages } from './ImageText'
import { failed } from '../notices'
import { paint } from './ui/paint'

export interface InputProps {
  running: boolean
  /** The empty input's hint (default: Message). */
  placeholder?: string
  /** The draft, kept by the app (the pending panel reads it). */
  text: string
  onText: (text: string) => void
  /** The draft's pasted images (those whose marker is in the text are sent). */
  images: readonly PastedImage[]
  onImage: (image: PastedImage) => void
  /**
   * `text` as sent (mentions as plain paths), and as typed (to put back if
   * it fails). `false`: not sent after all, the text stays.
   */
  onSend: (text: string, typed: string) => boolean | void
  onStop: () => void
  /** Tab: moves the focus to the pending panel, if there is one (true when it did). */
  onTab: () => boolean
  /** The project's files and folders for the `@` picker (folders end with `/`). */
  onFiles: () => Promise<string[]>
  ref?: (area: HTMLTextAreaElement) => void
  /** Why the draft cannot be sent (its images, to a model that takes none), under the box; it stays. */
  refused?: string
  /** Why the last message did not go (it is back in the box), under it. */
  failed?: string
  /** Under the box: the session's settings. */
  footer?: JSX.Element
  /** The box's outline while typing: the role's color (`#rrggbb`); none: the accent. */
  outline?: string
  /**
   * The agent's questions are open: the box is the current question's own
   * answer, framed with them (`text` and `onText` are that answer). Enter
   * moves on instead of sending; no images (answers are text).
   */
  answering?: Answering
}

/**
 * The message input. Enter sends, Shift+Enter or Alt+Enter is a new line. While a turn
 * runs, a message steers it, and the stop button (or Esc) stops it. `@`
 * opens a picker of the project's files; a mention is sent as the plain path.
 * A pasted or dropped image goes in at the cursor as a small thumbnail.
 */
/** What the box does while it holds an answer (see `InputProps.answering`). */
export interface Answering {
  placeholder: string
  /** The Send tab: nothing to type, Enter sends the answers. */
  readOnly: boolean
  onEnter: () => void
  /** ↑ at the start of the text: back to the options. */
  onUp: () => void
  /** The bar's button, in place of send: Next, or Send for the only question; primary once answered. */
  label: string
  ready: boolean
  onConfirm: () => void
  /** The button denies (an approval's "do this instead"): red, and only once there is text. */
  deny?: boolean
}

export function Input(props: InputProps) {
  let area!: HTMLTextAreaElement
  const text = () => props.text
  const setText = (value: string) => props.onText(value)

  const fit = () => {
    area.style.height = 'auto'
    const max = window.innerHeight * 0.4
    area.style.height = `${Math.min(area.scrollHeight, max)}px`
    // A scrollbar only once the text outgrows the input.
    area.style.overflowY = area.scrollHeight > max ? 'auto' : 'hidden'
  }
  const send = () => {
    if (props.answering) return props.answering.onEnter()
    const message = text()
    if (!message.trim() || props.refused) return
    // Cleared first: sending may put another text in (an edit gives the draft set aside back).
    setText('')
    if (props.onSend(toSent(unmention(message)), message) === false) setText(message)
  }

  // The `@` picker: the mention at the cursor, the project's files (listed once per mention).
  const [mention, setMention] = createSignal<{ start: number; query: string } | null>(null)
  const [files, setFiles] = createSignal<string[]>()
  const [chosen, setChosen] = createSignal(0)
  /** Where Esc closed the picker: it stays closed for that mention. */
  let dismissed = -1
  const look = () => {
    const found = area.selectionStart === area.selectionEnd ? mentionAt(area.value, area.selectionStart) : null
    const was = mention()
    if (found?.start !== was?.start) {
      setFiles(undefined)
      if (found && found.start !== dismissed) {
        void props.onFiles().then(
          (list) => mention()?.start === found.start && setFiles(list),
          (error: unknown) => {
            // Not "No matching file": the listing failed, and says why.
            setFiles([])
            failed('Could not list the files', error)
          },
        )
      }
    }
    if (!found) dismissed = -1
    setMention(found && found.start !== dismissed ? found : null)
    setChosen(0)
  }
  const matches = createMemo(() => {
    const at = mention()
    const list = files()
    return at && list ? rank(list, at.query) : []
  })
  const picking = () => mention() !== null
  const pick = (path: string) => {
    const at = mention()
    if (!at) return
    const done = insertMention(text(), at.start, area.selectionStart, path)
    setText(done.text)
    area.value = done.text
    area.setSelectionRange(done.cursor, done.cursor)
    area.focus()
    look()
  }
  const pickerKey = (event: KeyboardEvent): boolean => {
    if (!picking()) return false
    const count = matches().length
    if (event.key === 'Escape') {
      dismissed = mention()!.start
      setMention(null)
    } else if (event.key === 'ArrowDown' && count) {
      setChosen((chosen() + 1) % count)
    } else if (event.key === 'ArrowUp' && count) {
      setChosen((chosen() - 1 + count) % count)
    } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey && count) {
      pick(matches()[chosen()]!)
    } else {
      return false
    }
    event.preventDefault()
    event.stopPropagation()
    return true
  }
  // Fits the height to the text, however it changed.
  createEffect(() => {
    text()
    queueMicrotask(fit)
  })

  const empty = () => !text().trim()

  return (
    <div class="px-4 pb-3">
      <div class="relative mx-auto chat-column" data-tour="composer">
        <Show when={picking()}>
          <FileList files={files()} matches={matches()} chosen={chosen()} onChoose={setChosen} onPick={pick} />
        </Show>
        {/* On the questions' Review step, their buttons replace the box. */}
        <Show when={!props.answering?.readOnly}>
          <div
            ref={(element) => paint(element, '--outline', () => props.outline ?? 'var(--color-accent)')}
            class={
              props.answering
                ? // One frame with the questions above: their border, a line between.
                  'flex cursor-text items-end rounded-b-box border border-attention/70 border-t-line bg-bg'
                : 'flex cursor-text items-end rounded-box border border-line bg-panel transition-colors not-focus-within:hover:border-edge focus-within:border-(--outline) focus-within:bg-raised in-[.away]:border-line! in-[.away]:bg-panel!'
            }
            onMouseDown={(event) => {
              // A click on the box's empty space focuses the text, not nothing.
              if (event.target === event.currentTarget) {
                event.preventDefault()
                area.focus()
              }
            }}
          >
            <ImageArea
              text={text()}
              images={props.images}
              area={() => area}
              class="group/area min-w-0 flex-1"
              textClass="py-3 pl-4 text-chat text-muted group-focus-within/area:text-bright in-[.away]:text-muted!"
            >
            <textarea
              ref={(element) => {
                area = element
                props.ref?.(element)
              }}
              rows={1}
              class="block max-h-[40vh] min-h-12 w-full resize-none overflow-hidden bg-transparent py-3 pl-4 text-chat text-muted transition-colors placeholder:text-muted/70 focus:text-bright focus:outline-none in-[.away]:text-muted! focus-visible:outline-none"
              placeholder={
                props.answering?.placeholder ??
                (props.running ? 'Steer: the agent reads it after its current step' : (props.placeholder ?? 'Message'))
              }
              readOnly={props.answering?.readOnly}
              value={text()}
              onInput={(event) => {
                setText(event.currentTarget.value)
                look()
              }}
              onClick={look}
              onKeyUp={(event) => ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) && look()}
              onBlur={() => setMention(null)}
              onPaste={(event) => {
                const files = pastedImages(event)
                if (!files.length) return
                event.preventDefault()
                if (!props.answering) attach(area, files, props.images, props.onImage)
              }}
              onDragOver={(event) => {
                if (event.dataTransfer?.types.includes('Files') || event.dataTransfer?.types.includes(PATH_DRAG)) event.preventDefault()
              }}
              onDrop={(event) => {
                // A file or folder of the project, from the Files panel: mentioned, as `@` would.
                const path = event.dataTransfer?.getData(PATH_DRAG)
                if (path) {
                  event.preventDefault()
                  const done = dropMention(text(), area.selectionStart, path)
                  setText(done.text)
                  area.value = done.text
                  area.setSelectionRange(done.cursor, done.cursor)
                  area.focus()
                  return
                }
                const files = droppedImages(event)
                event.preventDefault()
                if (files.length && !props.answering) attach(area, files, props.images, props.onImage)
              }}
              onKeyDown={(event) => {
                if (pickerKey(event)) return
                if (markerKey(event, area)) return
                if (event.key === 'Tab' && !event.shiftKey && props.onTab()) {
                  event.preventDefault()
                  return
                }
                if (props.answering && event.key === 'ArrowUp' && area.selectionStart === 0 && area.selectionEnd === 0) {
                  event.preventDefault()
                  props.answering.onUp()
                  return
                }
                // Enter sends; Shift+Enter and Alt+Enter start a new line. Alt+Enter is no new line in a
                // text area by itself: it is put in (undo keeps it).
                if (event.key === 'Enter' && event.altKey) {
                  event.preventDefault()
                  document.execCommand('insertText', false, '\n')
                  return
                }
                if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                  event.preventDefault()
                  send()
                }
              }}
            />
            </ImageArea>
            <Show
              when={props.answering}
              fallback={
                <Show
                  when={props.running && empty()}
                  fallback={
                    <button
                      type="button"
                      title={`${props.running ? 'Steer' : 'Send'} (Enter)`}
                      aria-label={props.running ? 'Steer the running turn' : 'Send'}
                      disabled={empty() || !!props.refused}
                      class="m-1.5 flex size-9 shrink-0 items-center justify-center rounded-ui text-muted transition-colors enabled:text-bright enabled:hover:bg-hover disabled:opacity-60"
                      onClick={send}
                    >
                      <CornerDownLeft size={18} />
                    </button>
                  }
                >
                  <button
                    type="button"
                    title="Stop (Esc)"
                    aria-label="Stop the running turn"
                    class="m-1.5 flex size-9 shrink-0 items-center justify-center rounded-ui text-bright hover:bg-hover"
                    onClick={() => props.onStop()}
                  >
                    <Square size={13} fill="currentColor" />
                  </button>
                </Show>
              }
            >
              {(answering) => (
                // Answering: done with this question (Next), or the only one (Send); primary once answered.
                <button
                  type="button"
                  class={`m-1.5 shrink-0 ${answering().deny ? 'button-deny' : answering().ready ? 'button-attention' : 'button'}`}
                  disabled={answering().deny && !answering().ready}
                  title={answering().deny ? `${answering().label} (Enter)` : `${answering().label} (Ctrl+Enter in the options)`}
                  onClick={() => answering().onConfirm()}
                >
                  {answering().label}
                </button>
              )}
            </Show>
          </div>
        </Show>
        <Show when={props.refused ?? props.failed}>
          {(why) => (
            <div role={props.refused ? 'status' : 'alert'} class="px-1 pt-1.5 text-small text-attention">
              {why()}
            </div>
          )}
        </Show>
        <div class="flex h-9 items-center pt-1">{props.footer}</div>
      </div>
    </div>
  )
}

/** The `@` picker's list, above the input: folders and files, the chosen one highlighted. */
function FileList(props: {
  files: string[] | undefined
  matches: string[]
  chosen: number
  onChoose: (index: number) => void
  onPick: (path: string) => void
}) {
  let list!: HTMLDivElement
  // The chosen row stays in view while the arrows move it.
  createEffect(() => list.children[props.chosen]?.scrollIntoView({ block: 'nearest' }))
  return (
    <div
      ref={list}
      role="listbox"
      aria-label="Files"
      class="absolute bottom-full left-0 z-10 mb-2 max-h-72 w-full max-w-xl overflow-y-auto rounded-box border border-edge bg-panel p-1 font-mono text-label shadow-xl shadow-black"
      // The text keeps the focus.
      onMouseDown={(event) => event.preventDefault()}
    >
      <Show
        when={props.matches.length}
        fallback={
          <div class="px-2.5 py-1.5 font-ui text-muted">{props.files ? 'No matching file' : 'Listing files…'}</div>
        }
      >
        <For each={props.matches}>
          {(path, index) => {
            const folder = path.endsWith('/')
            const cut = path.replace(/\/$/, '').lastIndexOf('/') + 1
            return (
              <div
                role="option"
                aria-selected={index() === props.chosen}
                class="flex cursor-pointer items-center gap-2 rounded-ui px-2.5 py-1 aria-selected:bg-hover"
                onMouseMove={() => props.onChoose(index())}
                onClick={() => props.onPick(path)}
              >
                <Show when={folder} fallback={<File size={13} class="shrink-0 text-muted" />}>
                  <Folder size={13} class="shrink-0 text-muted" />
                </Show>
                <span class="min-w-0 truncate">
                  <span class="text-muted">{path.slice(0, cut)}</span>
                  <span class="text-bright">{path.slice(cut)}</span>
                </span>
              </div>
            )
          }}
        </For>
      </Show>
    </div>
  )
}
