/** The chat: a reply streamed and kept, a message moka refused, keys during a turn. */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { words } from '../../scripts/headless'
import { run, session, useApp } from './smoke-env'

useApp()

describe('the app', () => {
  it('sends a message, streams the reply, and keeps the session after a restart', async () => {
    run.model.script([...words('Hello there, from the fake model. ')])
    let ui = await session()
    await ui.send('Hi')
    await ui.until(`document.body.innerText.includes('from the fake model.')`)
    // The turn ended: quitting during it would lose the reply (MOKA_ISSUES.md).
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]')`)
    expect(ui.errors).toEqual([])
    await ui.quit()

    ui = await run.launch()
    await ui.until(`document.body.innerText.includes('Chat #1')`)
    await ui.click('button', 'Chat #1')
    await ui.until(`document.body.innerText.includes('from the fake model.')`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('puts back a message moka could not take, and says why', async () => {
    const ui = await session()
    // moka cannot start: its config no longer reads.
    writeFileSync(join(run.root, 'xdg-config', 'mokaccino', 'moka', 'servers.toml'), '[servers.fake\n')
    await ui.send('A long message, typed with care')
    await ui.until(`document.querySelector('[role="alert"]')?.textContent.includes('not sent')`)
    expect(await ui.evaluate(`document.querySelector('textarea').value`)).toBe('A long message, typed with care')
    await ui.quit()
  })

  it('closes a menu with Escape during a turn, and the turn goes on', async () => {
    run.model.script([...words('one two three four five six seven eight nine ten. ', 300)])
    const ui = await session()
    await ui.send('Count')
    await ui.until(`document.body.innerText.includes('two')`)
    const stop = `document.querySelector('[aria-label="Stop the running turn"]')`
    await ui.until(stop)
    // The project's right-click menu, then Escape.
    await ui.evaluate(`(() => {
      const row = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'alpha').parentElement
      row.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 1000, clientY: 60 }))
    })()`)
    await ui.until(`document.querySelector('[role="menu"]')`)
    await ui.key('Escape', 'Escape', 27)
    await ui.until(`!document.querySelector('[role="menu"]')`)
    expect(await ui.evaluate(`!!${stop}`)).toBe(true)
    await ui.until(`document.body.innerText.includes('ten.')`)
    expect(await ui.shows('stopped')).toBe(false)
    await ui.quit()
  })

  it('leaves the keys to a draft being typed as an approval comes', async () => {
    run.model.script([{ wait: 1500 }, { tool: 'bash', args: { command: 'echo hi' }, id: 'b1' }], [{ text: 'done' }])
    const ui = await session()
    await ui.send('Run it')
    await ui.evaluate(`document.querySelector('textarea').focus()`)
    await ui.call('Input.insertText', { text: 'still typin' })
    await ui.until(`document.querySelector('[data-pending]')`, 15_000)
    // The keys that would approve or deny it go to the draft.
    for (const [key, code] of [['g', 'KeyG'], [' ', 'Space'], ['y', 'KeyY'], ['n', 'KeyN']] as const) {
      await ui.call('Input.dispatchKeyEvent', { type: 'keyDown', key, code, text: key })
      await ui.call('Input.dispatchKeyEvent', { type: 'keyUp', key, code })
    }
    expect(await ui.evaluate(`document.querySelector('textarea').value`)).toBe('still typing yn')
    expect(await ui.evaluate(`!!document.querySelector('[data-pending]')`)).toBe(true)
    // Tab: the panel has the keys; y approves.
    await ui.key('Tab', 'Tab', 9)
    await ui.until(`document.querySelector('[data-pending]')?.contains(document.activeElement)`)
    await ui.call('Input.dispatchKeyEvent', { type: 'keyDown', key: 'y', code: 'KeyY', text: 'y' })
    await ui.until(`!document.querySelector('[data-pending]')`)
    await ui.until(`document.body.innerText.includes('done')`)
    // The draft is still there.
    await ui.until(`document.querySelector('textarea').value === 'still typing yn'`)
    await ui.quit()
  })

  it('opens a past chat as a preview, kept once a message is sent in it', async () => {
    run.model.script([...words('first. ')], [...words('second. ')])
    const ui = await session()
    const italic = `[...document.querySelectorAll('[role=tab]')].some((tab) => tab.textContent.includes('Chat #1') && tab.querySelector('.italic'))`
    // Made with New session: kept at once.
    expect(await ui.evaluate(italic)).toBe(false)
    await ui.send('Hi')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('first.')`)
    await ui.click('button', 'Close Chat #1')
    await ui.until(`![...document.querySelectorAll('[role=tab]')].some((tab) => tab.textContent.includes('Chat #1'))`)
    await ui.click('button', 'Chat #1')
    await ui.until(italic)
    await ui.send('Again')
    await ui.until(`!(${italic})`)
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]')`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })
})
