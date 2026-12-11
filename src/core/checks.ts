/**
 * What the window sends the core, checked before anything is done with it:
 * the window is untrusted (core.ts's intents call these first).
 */
import { IMAGE_MARKER, IMAGE_TYPES, type Answers, type PastedImage, type Settings } from '../shared'

/** The longest message accepted from the window. */
export const MAX_PROMPT = 1024 * 1024

/** The most images one message takes, and the largest (base64 characters, about 30 MB of image). */
const MOST_IMAGES = 20
const LARGEST_IMAGE = 40 * 1024 * 1024

/** A message to send, checked (not empty, not too long, its images): the images that go with it. */
export function checkMessage(message: unknown, images: unknown): PastedImage[] {
  if (typeof message !== 'string' || !message.trim()) throw new Error('empty message')
  if (message.length > MAX_PROMPT) throw new Error('message too long')
  return checkImages(images, message)
}

/** Pasted images, checked; only those whose marker is in `text` (moka would drop the others). */
function checkImages(value: unknown, text: string): PastedImage[] {
  if (!Array.isArray(value) || value.length > MOST_IMAGES) throw new Error('bad images')
  const marked = new Set([...text.matchAll(IMAGE_MARKER)].map((match) => Number(match[1])))
  return value
    .map((image: unknown): PastedImage => {
      const { n, name, mime, data } = (image ?? {}) as Record<string, unknown>
      if (
        typeof n !== 'number' ||
        !Number.isInteger(n) ||
        n < 1 ||
        typeof name !== 'string' ||
        name.length > 200 ||
        !IMAGE_TYPES.includes(mime as PastedImage['mime']) ||
        typeof data !== 'string' ||
        !data ||
        data.length > LARGEST_IMAGE ||
        !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
      ) {
        throw new Error('bad image')
      }
      return { n, name, mime: mime as PastedImage['mime'], data }
    })
    .filter((image) => marked.has(image.n))
}

export function checked(value: unknown, what: string): string {
  if (typeof value !== 'string' || !value || value.length > 200) throw new Error(`bad ${what}`)
  return value
}

export function text(value: unknown, what: string, empty = false): string {
  if (typeof value !== 'string' || (!empty && !value) || value.length > MAX_PROMPT) {
    throw new Error(`bad ${what}`)
  }
  return value
}

/**
 * A settings change: any of server, model, effort, role (a name, or null for
 * moka's choice) and sandbox (a name, or null for none: tools on the host).
 */
export function checkSettings(value: unknown): Settings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('bad settings')
  const change: Settings = {}
  for (const [key, setting] of Object.entries(value as Record<string, unknown>)) {
    if (!['server', 'model', 'effort', 'role', 'sandbox'].includes(key)) throw new Error(`unknown setting ${key}`)
    if (setting !== null && (typeof setting !== 'string' || !setting.trim() || setting.length > 200)) {
      throw new Error(`bad ${key}`)
    }
    if (key === 'sandbox') change.sandbox = setting as string | null
    else change[key as 'server'] = (setting as string | null) ?? undefined
  }
  if (change.model !== undefined && change.server === undefined) throw new Error('a model belongs to a server')
  return change
}

/** Answers as moka takes them: `{ id: { choices: string[], text: string } }`, or null. */
export function checkAnswers(value: unknown): Answers | null {
  if (value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw new Error('bad answers')
  const answers: Answers = {}
  for (const [id, answer] of Object.entries(value as Record<string, unknown>)) {
    const { choices, text: written } = (answer ?? {}) as { choices?: unknown; text?: unknown }
    if (!Array.isArray(choices) || !choices.every((choice) => typeof choice === 'string')) {
      throw new Error('bad answers')
    }
    answers[id] = { choices: choices as string[], text: text(written ?? '', 'answer', true) }
  }
  return answers
}
