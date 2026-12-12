/** A streaming reply: its finished blocks kept, so a selection in them stays. */
import { describe, expect, it } from 'vitest'
import { words } from '../../scripts/headless'
import { session, run, useApp } from './smoke-env'

useApp()

describe('the app', () => {
  it('keeps the blocks of a streaming reply once done: a selection in them stays', async () => {
    const text = 'First paragraph, done early.\n\n```ts\nconst a = 1\n```\n\n' + 'and more words '.repeat(60) + '\n\nThe end.'
    run.model.script(words(text, 30))
    const ui = await session()
    await ui.send('go')
    await ui.until(`document.querySelector('.markdown pre') && document.querySelector('[aria-label="Stop the running turn"]')`)
    // Select the first paragraph while the reply goes on.
    await ui.evaluate(`(() => { const p = document.querySelector('.markdown p'); const range = document.createRange(); range.selectNodeContents(p); getSelection().removeAllRanges(); getSelection().addRange(range); window.__first = p })()`)
    await ui.sleep(800)
    expect(await ui.evaluate<boolean>(`!!document.querySelector('[aria-label="Stop the running turn"]')`)).toBe(true)
    expect(await ui.evaluate<string>(`getSelection().toString()`)).toBe('First paragraph, done early.')
    expect(await ui.evaluate<boolean>(`window.__first.isConnected`)).toBe(true)
    // Ended: the reply whole, once.
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]')`, 30_000)
    await ui.until(`document.querySelector('.markdown')?.innerText.includes('The end.')`)
    expect(await ui.evaluate<number>(`document.querySelectorAll('.markdown pre').length`)).toBe(1)
    expect(await ui.evaluate<number>(`document.querySelectorAll('.markdown .caret').length`)).toBe(0)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })
})
