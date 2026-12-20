import { Image } from 'lucide-solid'
import { createEffect, createMemo, on, For, onCleanup, onMount, Show, type JSX } from 'solid-js'
import type { PastedImage } from '../../../shared'
import { hasMarker, isImage, marker, markerAt, nextNumber, segments, shown } from '../images'
import { hasMention, mentionSegments } from '../mentions'
import { call } from '../notices'

const ZERO_WIDTH = String.fromCharCode(0x200b)

/**
 * A text area whose `[image #n]` markers show as small thumbnails and whose
 * `@path` mentions are accented: a backdrop under the text area draws the text
 * again (same font, padding and wrapping); while either is in, the text area's
 * own text is transparent (its caret and selection stay). `children` is the
 * text area; `textClass` gives the backdrop the text area's padding, size and
 * colours.
 */
export function ImageArea(props: {
  text: string
  images: readonly PastedImage[]
  area: () => HTMLTextAreaElement | undefined
  textClass: string
  class?: string
  children: JSX.Element
}) {
  let backdrop!: HTMLDivElement
  const urls = createMemo(() => new Map(props.images.map((image) => [image.n, shown(image).url])))
  const mirrored = () => hasMarker(props.text) || hasMention(props.text)

  // The backdrop scrolls with the text area, with the same scrollbar (so the same width).
  const follow = () => {
    const area = props.area()
    if (!area || !backdrop) return
    backdrop.style.setProperty('overflow-y', area.style.overflowY === 'auto' ? 'auto' : 'hidden')
    backdrop.scrollTop = area.scrollTop
  }
  createEffect(on(() => props.text, () => queueMicrotask(follow)))
  onMount(() => {
    const area = props.area()
    area?.addEventListener('scroll', follow)
    onCleanup(() => area?.removeEventListener('scroll', follow))
  })

  return (
    <div class={`image-area relative ${props.class ?? ''}`} data-images={mirrored() ? '' : undefined}>
      <Show when={mirrored()}>
        <div
          ref={(element) => {
            backdrop = element
            queueMicrotask(follow)
          }}
          aria-hidden="true"
          class={`pointer-events-none absolute inset-0 overflow-hidden break-words whitespace-pre-wrap ${props.textClass}`}
        >
          <For each={mentionSegments(props.text)}>
            {(part) => (
              <For each={segments(part.text)}>
                {(item) => {
                  if ('n' in item) return <Thumbnail text={item.text} n={item.n} url={urls().get(item.n)} />
                  return 'mention' in part ? <span class="text-accent">{item.text}</span> : item.text
                }}
              </For>
            )}
          </For>
          {/* A last empty line still takes its height. */}
          {ZERO_WIDTH}
        </div>
      </Show>
      {props.children}
    </div>
  )
}

/** One marker's thumbnail, exactly over its text (which keeps the layout). */
function Thumbnail(props: { text: string; n: number; url: string | undefined }) {
  return (
    <span class="relative whitespace-nowrap">
      <span class="text-transparent">{props.text}</span>
      <span class="absolute inset-x-0 top-1/2 flex h-[1.3em] -translate-y-1/2 items-center gap-1 overflow-hidden rounded-[5px] border border-edge bg-raised pr-1 text-meta leading-none text-muted">
        <Show when={props.url} fallback={<Image size={12} class="mx-1 shrink-0" />}>
          {(url) => <img src={url()} alt="" class="h-full w-8 shrink-0 object-cover" />}
        </Show>
        <span class="truncate">#{props.n}</span>
      </span>
    </span>
  )
}

/**
 * Puts image `files` at the cursor as markers (one edit, so one undo), then
 * reads them; `add` gets each one read. Numbers follow the draft's images.
 */
export function attach(
  area: HTMLTextAreaElement,
  files: File[],
  images: readonly PastedImage[],
  add: (image: PastedImage) => void,
) {
  let n = nextNumber(images, area.value)
  const numbered = files.map((file) => ({ file, n: n++ }))
  area.focus()
  document.execCommand('insertText', false, numbered.map((item) => marker(item.n)).join(' '))
  for (const { file, n } of numbered) void call(readImage(file, n), `Could not read ${file.name || 'the image'}`).then((image) => image && add(image))
}

/** The images of a paste (a screenshot), if it is only images: a paste with text stays text. */
export function pastedImages(event: ClipboardEvent): File[] {
  const data = event.clipboardData
  if (!data || data.types.includes('text/plain')) return []
  return [...data.files].filter((file) => isImage(file.type))
}

/** The images of a drop (other files are ignored). */
export function droppedImages(event: DragEvent): File[] {
  return [...(event.dataTransfer?.files ?? [])].filter((file) => isImage(file.type))
}

/**
 * A marker is one thing to the keys: Backspace and Delete take it whole,
 * the arrows step over it. True when the key was taken.
 */
export function markerKey(event: KeyboardEvent, area: HTMLTextAreaElement): boolean {
  const { key } = event
  if (area.selectionStart !== area.selectionEnd || event.shiftKey || event.altKey) return false
  const back = key === 'Backspace' || key === 'ArrowLeft'
  if (!back && key !== 'Delete' && key !== 'ArrowRight') return false
  const found = markerAt(area.value, area.selectionStart, back ? 'before' : 'after')
  if (!found) return false
  event.preventDefault()
  if (key === 'ArrowLeft' || key === 'ArrowRight') {
    const to = key === 'ArrowLeft' ? found.start : found.end
    area.setSelectionRange(to, to)
  } else {
    area.setSelectionRange(found.start, found.end)
    document.execCommand('delete')
  }
  return true
}

/** A pasted or dropped file, read as numbered image `n`. */
function readImage(file: File, n: number): Promise<PastedImage> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error ?? new Error('unreadable image'))
    reader.onload = () => {
      const url = String(reader.result)
      resolve({
        n,
        name: file.name || 'clipboard',
        mime: file.type as PastedImage['mime'],
        data: url.slice(url.indexOf(',') + 1),
      })
    }
    reader.readAsDataURL(file)
  })
}
