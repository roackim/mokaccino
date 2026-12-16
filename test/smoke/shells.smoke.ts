/** A chat's bash commands: the line's terminal button on hover, the shells under the input. */
import { describe, expect, it } from 'vitest'
import { run, session, useApp } from './smoke-env'

useApp()

const tabOpen = `[...document.querySelectorAll('[role=tab]')].some((tab) => tab.textContent.includes('echo from-the-shell'))`

describe('the app', () => {
  it("opens a bash call's output in a terminal tab, from its line or from the shells", async () => {
    run.model.script([{ tool: 'bash', args: { command: 'echo from-the-shell' }, id: 'b1' }], [{ text: 'done' }])
    const ui = await session()
    await ui.send('Run it')
    await ui.until(`document.querySelector('[data-pending]')`, 15_000)
    await ui.click('button', 'Approve')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('done')`, 15_000)

    // The line's button shows on hover.
    const button = `document.querySelector('[aria-label="Open the output in a terminal tab"]')`
    await ui.until(button)
    expect(await ui.evaluate(`getComputedStyle(${button}).display`)).toBe('none')
    const { x, y } = await ui.evaluate<{ x: number; y: number }>(`(() => {
      const line = ${button}.closest('button')
      const box = line.getBoundingClientRect()
      return { x: box.left + 40, y: box.top + box.height / 2 }
    })()`)
    await ui.call('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
    await ui.until(`getComputedStyle(${button}).display !== 'none'`)
    await ui.click('[aria-label="Open the output in a terminal tab"]')
    await ui.until(tabOpen)
    await ui.click('button', 'Close echo from-the-shell')
    await ui.until(`!(${tabOpen})`)

    // Under the input: how many run ("0 shells"); its list, the finished ones folded; its output.
    await ui.until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === '0 shells')`)
    await ui.evaluate(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '0 shells').click()`)
    await ui.until(`[...document.querySelectorAll('button[aria-expanded="false"]')].some((b) => b.textContent.trim() === '1 finished')`)
    expect(await ui.evaluate(`!!document.querySelector('[aria-label="Open the output of echo from-the-shell"]')`)).toBe(false)
    await ui.click('button', '1 finished')
    await ui.click('button', 'Open the output of echo from-the-shell')
    await ui.until(tabOpen)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })
})
