/**
 * The app itself, headless (scripts/headless.ts: no window on screen), with
 * the real moka and the fake model: what the core tests cannot reach, the
 * window. `npm run smoke` builds the app first. What the smoke files share;
 * split so a few apps run at once. `run` is a live binding: the test's own.
 */
import { afterEach, beforeEach } from 'vitest'
import { headless } from '../../scripts/headless'

type Run = Awaited<ReturnType<typeof headless>>
type Ui = Awaited<ReturnType<Run['launch']>>

export const CTRL = 2

export let run: Run

/** Each test of the file calling it: a fresh app folder, alpha its project. */
export function useApp(): void {
  beforeEach(async () => {
    run = await headless({ projects: ['alpha'] })
  })
  afterEach(async () => {
    await run.dispose()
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
