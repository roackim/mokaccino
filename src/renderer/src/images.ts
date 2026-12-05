/**
 * Images in a message: a pasted image sits in the text as an `[image #n]`
 * marker (as in moka's TUI), its bytes kept beside the text. Pure helpers,
 * tested in plain Node (reading files is `ImageText`'s).
 */
import { IMAGE_TYPES, type ImageShown, type PastedImage } from '../../core/events'

/**
 * A marker in a draft or a message: its space may be a no-break one. The
 * draft's markers have it, so a line never wraps inside one (its thumbnail
 * is drawn over it); they are sent with a plain space, as moka reads them.
 */
const MARKER = /\[image[ \u00a0]#(\d+)\]/g

/** The text split at its markers: plain text, and markers with their number. */
export type Segment = { text: string } | { text: string; n: number }

export function segments(text: string): Segment[] {
  const parts: Segment[] = []
  let last = 0
  for (const match of text.matchAll(MARKER)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) })
    parts.push({ text: match[0], n: Number(match[1]) })
    last = match.index + match[0].length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}

export function hasMarker(text: string): boolean {
  return segments(text).some((part) => 'n' in part)
}

/** The marker that ends at `cursor` (Backspace takes it whole), or that starts there (Delete). */
export function markerAt(text: string, cursor: number, side: 'before' | 'after'): { start: number; end: number } | null {
  for (const match of text.matchAll(MARKER)) {
    const start = match.index
    const end = start + match[0].length
    if (side === 'before' ? end === cursor : start === cursor) return { start, end }
  }
  return null
}

/** The number for the next image of a draft: one past the highest among its images and its text's markers. */
export function nextNumber(images: readonly { n: number }[], text: string): number {
  const marked = segments(text).flatMap((part) => ('n' in part ? [part.n] : []))
  return Math.max(0, ...images.map((image) => image.n), ...marked) + 1
}

/** A draft's marker (its no-break space keeps it on one line). */
export function marker(n: number): string {
  return `[image\u00a0#${n}]`
}

/** A draft's text as it is sent: plain spaces in the markers. */
export function toSent(text: string): string {
  return text.replace(MARKER, (_, n: string) => `[image #${n}]`)
}

/** A sent text as a draft again (an edited message). */
export function toDraft(text: string): string {
  return text.replace(MARKER, (_, n: string) => marker(Number(n)))
}

/** A shown image back to one that can be sent again (an edited message keeps its images); none when its bytes are gone. */
export function fromShown(image: ImageShown): PastedImage | undefined {
  const match = /^data:(image\/[a-z]+);base64,(.+)$/.exec(image.url)
  if (!match || !IMAGE_TYPES.includes(match[1] as PastedImage['mime'])) return undefined
  return { n: image.n, name: image.name, mime: match[1] as PastedImage['mime'], data: match[2]! }
}

/** A shown form of a pasted image (a `data:` URL). */
export function shown(image: PastedImage): ImageShown {
  return { n: image.n, name: image.name, url: `data:${image.mime};base64,${image.data}` }
}

export function isImage(type: string): type is PastedImage['mime'] {
  return IMAGE_TYPES.includes(type as PastedImage['mime'])
}

/**
 * Why a draft cannot be sent: it has an image and its model says it reads
 * none (as moka's TUI refuses it). A model that does not say is let through.
 */
export function refusal(text: string, model: { name: string; images: boolean | null } | undefined): string | undefined {
  if (!hasMarker(text) || model?.images !== false) return undefined
  return `${model.name} can't read images. Remove the image, or pick a vision model.`
}
