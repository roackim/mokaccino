/**
 * One way to say something failed, in the window: an error's words without
 * Electron's wrapper; a notice (a line at the bottom, until closed or for a
 * while); a call whose failure is said; a question asked in the app (not
 * the browser's `confirm`). Shown by `Notices` (components/Notices.tsx).
 */
import { createSignal } from 'solid-js'
import { api } from './api'

/** An error's words, without Electron's "Error invoking remote method '…': Error: ". */
export const errorText = (error: unknown): string =>
  String((error as Error | undefined)?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '')

interface Notice {
  id: number
  text: string
}

/** How long a notice stays (ms); one still there when the next comes stays too. */
const NOTICE_TIME = 8000
const [notices, setNotices] = createSignal<Notice[]>([])
let next = 0
export { notices }

/** Says `text` in a notice; one already shown with the same words is not doubled. */
export function notify(text: string): void {
  // Traced too (the log in the state folder), for a report to be followed back.
  void api.log('notice', text).catch(() => undefined)
  if (notices().some((one) => one.text === text)) return
  const id = ++next
  setNotices((all) => [...all, { id, text }])
  setTimeout(() => dismiss(id), NOTICE_TIME)
}

export function dismiss(id: number): void {
  setNotices((all) => all.filter((one) => one.id !== id))
}

/** `what` failed: said with why (`what: why`). */
export const failed = (what: string, error: unknown): void => notify(`${what}: ${errorText(error)}`)

/**
 * A call to the core whose failure is said (`what` failed: why), rather
 * than lost. Resolves to its value, or undefined when it failed.
 */
export function call<T>(promise: Promise<T>, what: string): Promise<T | undefined> {
  return promise.catch((error: unknown) => {
    failed(what, error)
    return undefined
  })
}

export interface Question {
  text: string
  /** The button that says yes: "Hide", "Edit". */
  yes: string
  answer: (yes: boolean) => void
}

const [question, setQuestion] = createSignal<Question>()
export { question }

/** Asks `text` in the app; true when the user says `yes`. A question asked over another answers that one no. */
export function ask(text: string, yes: string): Promise<boolean> {
  question()?.answer(false)
  return new Promise((resolve) => {
    const asked: Question = {
      text,
      yes,
      answer: (said) => {
        if (question() === asked) setQuestion(undefined)
        resolve(said)
      },
    }
    setQuestion(asked)
  })
}
