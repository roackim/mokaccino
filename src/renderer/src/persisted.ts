/**
 * The window's own state, kept between runs in `localStorage` (this
 * window's layout: widths, what is open, the tabs). Not prefs: prefs are
 * settings the user picks (shared with the core, `settings.json`); these
 * follow what the user does. Keys kebab-case.
 */
import { createSignal } from 'solid-js'

export interface Persisted<T> {
  (): T
  /** Sets it, and keeps it. */
  set: (value: T) => void
  /** Back to the default, forgotten. */
  reset: () => void
}

/**
 * A signal kept under `key`. `read` takes the stored text (null: none)
 * and gives the value, or undefined when it is not one (the default then);
 * `write` gives the text (JSON by default). `was`: an older key, read once
 * when `key` has nothing, then dropped.
 */
export function persisted<T>(
  key: string,
  initial: T,
  read: (text: string) => T | undefined = (text) => JSON.parse(text) as T,
  options: { write?: (value: T) => string; was?: string } = {},
): Persisted<T> {
  const write = options.write ?? ((value: T) => JSON.stringify(value))
  const load = (): T => {
    let text = localStorage.getItem(key)
    if (text === null && options.was) {
      text = localStorage.getItem(options.was)
      localStorage.removeItem(options.was)
      if (text !== null) localStorage.setItem(key, text)
    }
    if (text === null) return initial
    try {
      return read(text) ?? initial
    } catch {
      return initial
    }
  }
  const [value, setValue] = createSignal<T>(load())
  // The signal itself, with its setters: read it as any accessor.
  // eslint-disable-next-line solid/reactivity -- the accessor is handed on, not read here
  return Object.assign(value, {
    set: (next: T) => {
      setValue(() => next)
      localStorage.setItem(key, write(next))
    },
    reset: () => {
      setValue(() => initial)
      localStorage.removeItem(key)
    },
  })
}

/** A width kept as a number of pixels. */
export const persistedNumber = (key: string, initial: number): Persisted<number> =>
  persisted(key, initial, (text) => Number(text) || undefined, { write: String })

