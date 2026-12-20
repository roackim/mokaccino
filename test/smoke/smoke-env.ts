/**
 * The app itself, headless (scripts/headless.ts: no window on screen), with
 * the real moka and the fake model: what the core tests cannot reach, the
 * window. `npm run smoke` builds the app first. What the smoke files share;
 * split so a few apps run at once. `run` is a live binding: the test's own.
 */
import { afterEach, beforeEach, expect } from 'vitest'
import { headless } from '../../scripts/headless'

type Run = Awaited<ReturnType<typeof headless>>
type Ui = Awaited<ReturnType<Run['launch']>>

export const CTRL = 2

export let run: Run

/** Each test of the file calling it: a fresh app folder, alpha its project. */
export function useApp(): void {
  const launched: Ui[] = []
  beforeEach(async () => {
    run = await headless({ projects: ['alpha'] })
    const launch = run.launch
    run.launch = async () => {
      const ui = await launch()
      launched.push(ui)
      return ui
    }
  })
  afterEach(async () => {
    try {
      // A test expecting a renderer error asserts it, then clears ui.errors to opt out.
      for (const ui of launched) expect(ui.errors).toEqual([])
    } finally {
      launched.length = 0
      await run.dispose()
    }
  })
}

/** The app, a session started in alpha. */
export async function session(): Promise<Ui> {
  const ui = await run.launch()
  await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
  await ui.click('button', 'New session in alpha')
  await ui.until(`document.querySelector('textarea')`)
  return ui
}
