/** Sessions and tabs: renamed, gone, hidden, and a crashed page. */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CTRL, run, session, useApp } from './smoke-env'

useApp()

describe('the app', () => {
  it('cancels a rename with Escape', async () => {
    run.model.script([{ text: 'hi' }])
    const ui = await session()
    await ui.send('Hello')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('hi')`)
    await ui.click('button', 'Rename')
    const field = `document.querySelector('[aria-label="Session title"]')`
    await ui.until(field)
    await ui.call('Input.insertText', { text: 'Another name' })
    await ui.key('Escape', 'Escape', 27)
    await ui.until(`!${field}`)
    await ui.sleep(300)
    expect(await ui.shows('Another name')).toBe(false)
    expect(await ui.shows('Chat #1')).toBe(true)
    await ui.quit()
  })

  it("folds a project from its arrow without showing it", async () => {
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    const row = `document.querySelector('[aria-expanded][title$="alpha"]')`
    const main = `document.querySelector('main')?.innerText ?? ''`
    const before = await ui.evaluate<string>(main)
    const open = await ui.evaluate<string>(`${row}.getAttribute('aria-expanded')`)
    await ui.evaluate(`${row}.querySelector('[data-fold]').click()`)
    await ui.until(`${row}.getAttribute('aria-expanded') !== '${open}'`)
    await ui.evaluate(`${row}.querySelector('[data-fold]').click()`)
    await ui.until(`${row}.getAttribute('aria-expanded') === '${open}'`)
    await ui.sleep(300)
    expect(await ui.evaluate<string>(main)).toBe(before)
    // The name still shows it.
    await ui.evaluate(`${row}.click()`)
    await ui.until(`${main} !== ${JSON.stringify(before)}`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('opens the last panel used on a project with nothing open, and only if no panel is', async () => {
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    const pressed = `[...document.querySelectorAll('nav[aria-label="Panels"] [aria-pressed="true"]')].map((b) => b.getAttribute('aria-label'))`
    expect(await ui.evaluate<string[]>(pressed)).toEqual([])
    await ui.evaluate(`document.querySelector('[aria-expanded][title$="alpha"]').click()`)
    await ui.until(`${pressed}.join() === 'Files'`)
    // The panel names the project it is about; the sidebar marks it.
    await ui.until(`document.querySelector('aside[aria-label="Files"]')?.textContent.includes('Files · alpha')`)
    expect(await ui.evaluate<string[]>(`[...document.querySelectorAll('[aria-current="true"]')].map((row) => row.textContent.trim())`)).toContain('alpha')
    // Roles and sandboxes, a panel each.
    await ui.click('nav[aria-label="Panels"] button', 'Roles')
    await ui.until(`document.querySelector('aside[aria-label="Roles"]')?.innerText.includes('careful')`)
    await ui.click('nav[aria-label="Panels"] button', 'Sandboxes')
    await ui.until(`document.querySelector('aside[aria-label="Sandboxes"]')?.innerText.length > 0`)
    // Another panel open: showing the project again leaves it.
    await ui.click('nav[aria-label="Panels"] button', 'History')
    await ui.until(`${pressed}.join() === 'History'`)
    await ui.evaluate(`document.querySelector('[aria-expanded][title$="alpha"]').click()`)
    await ui.sleep(300)
    expect(await ui.evaluate<string[]>(pressed)).toEqual(['History'])
    // A tab opened then closed, the last: the project stays, its panel open.
    await ui.click('button', 'New session in alpha')
    await ui.until(`document.querySelector('textarea')`)
    await ui.evaluate(`document.querySelector('[aria-label^="Close"]').click()`)
    await ui.until(`!document.querySelector('textarea')`)
    await ui.sleep(300)
    expect(await ui.evaluate<string[]>(pressed)).toEqual(['History'])
    expect(await ui.evaluate<string>(`document.querySelector('main').innerText`)).toContain('New session')
    // Home and back to it: still no tab (none opened for it, not its last chat).
    await ui.key('0', 'Digit0', 48, CTRL)
    await ui.until(`!document.querySelector('[role=tab], [aria-label^="Close "]') && document.body.innerText.includes('Get started') || document.querySelector('[aria-label="New session in alpha"]')`)
    await ui.evaluate(`document.querySelector('[aria-expanded][title$="alpha"]').click()`)
    await ui.sleep(500)
    expect(await ui.evaluate(`!!document.querySelector('textarea')`)).toBe(false)
    expect(await ui.evaluate(`!!document.querySelector('[aria-label^="Close "]')`)).toBe(false)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('takes the tour from the palette, always from the start: a server and a project to have, then the panels shown', async () => {
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    const card = `(document.querySelector('[role=dialog][aria-label=Tour]')?.textContent ?? '')`
    const tour = '[role=dialog][aria-label=Tour] button'
    const start = async () => {
      await ui.key('p', 'KeyP', 80, CTRL)
      await ui.call('Input.insertText', { text: 'tour' })
      await ui.until(`document.querySelector('[aria-label=Commands]')?.textContent.includes('Take the tour')`)
      await ui.key('Enter', 'Enter', 13)
    }
    await start()
    // A server answers already: said so, Next goes on.
    await ui.until(`${card}.includes('Connect a model server') && ${card}.includes('Already done')`)
    await ui.click(tour, 'Next')
    // alpha is in the list but not on screen: the step waits for it.
    await ui.until(`${card}.includes('Open a project')`)
    expect(await ui.evaluate<string>(card)).not.toContain('Already done')
    // The card does the step: the folder picker, over which the tour steps aside.
    await ui.click(tour, 'Open a folder')
    await ui.until(`document.querySelector('[role=dialog]:not([aria-label=Tour])') && document.querySelector('[role=dialog][aria-label=Tour]').classList.contains('hidden')`)
    await ui.key('Escape', 'Escape', 27)
    await ui.until(`!document.querySelector('[role=dialog][aria-label=Tour]').classList.contains('hidden')`)
    await ui.evaluate(`document.querySelector('[aria-expanded][title$="alpha"]').click()`)
    // Then the panels, each shown, Back and Next.
    await ui.until(`${card}.includes('Sessions') && document.querySelector('aside[aria-label="Sessions"]')`)
    await ui.click(tour, 'Next')
    await ui.until(`${card}.includes('double-click') && document.querySelector('aside[aria-label="Files"]')`)
    await ui.click(tour, 'Back')
    await ui.until(`document.querySelector('aside[aria-label="Sessions"]')`)
    await ui.click(tour, 'Next')
    await ui.click(tour, 'Next')
    await ui.until(`${card}.includes('How the agent works') && document.querySelector('aside[aria-label="Roles"]')`)
    // The panel and its icon both lit, and staying so.
    await ui.sleep(500)
    expect(await ui.evaluate<number>(`document.querySelectorAll('.outline-accent.pointer-events-none').length`)).toBe(2)
    await ui.click(tour, 'Next')
    await ui.until(`document.querySelector('aside[aria-label="Sandboxes"]')`)
    await ui.click(tour, 'Done')
    await ui.until(`${card}.includes('All set')`)
    await ui.click(tour, 'Close')
    await ui.until(`!document.querySelector('[role=dialog][aria-label=Tour]')`)
    // Again: from the start.
    await start()
    await ui.until(`${card}.includes('Connect a model server')`)
    await ui.click(tour, 'End the tour')
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it("closes the tab of a chat gone while the app was closed", async () => {
    run.model.script([{ text: 'one' }], [{ text: 'two' }])
    let ui = await session()
    await ui.send('First')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('one')`)
    await ui.click('button', 'New session in alpha')
    await ui.until(`document.body.innerText.includes('Chat #2')`)
    await ui.send('Second')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('two')`)
    await ui.quit()
    // Chat #1 goes behind the app's back.
    const sessions = join(run.root, 'state', 'mokaccino', 'sessions')
    const first = readdirSync(sessions).find((id) => (JSON.parse(readFileSync(join(sessions, id, 'session.json'), 'utf8')) as { number?: number }).number === 1)!
    rmSync(join(sessions, first), { recursive: true })

    ui = await run.launch()
    await ui.until(`document.body.innerText.includes('Chat #2')`)
    await ui.click('button', 'Chat #2')
    await ui.until(`document.body.innerText.includes('two')`)
    const tabs = await ui.evaluate<string[]>(`[...document.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent.trim())`)
    expect(tabs).toEqual(['Chat #2'])
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it("keeps a hidden project's chat tabs for when it is shown again", async () => {
    run.model.script([{ text: 'hi' }])
    let ui = await session()
    await ui.send('Hello')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('hi')`)
    await ui.quit()
    // Hidden while the app is closed: its sessions are not listed at start.
    const projects = join(run.root, 'state', 'mokaccino', 'projects.json')
    const kept = readFileSync(projects, 'utf8')
    writeFileSync(projects, '[]\n')
    ui = await run.launch()
    await ui.sleep(1500)
    await ui.quit()
    writeFileSync(projects, kept)
    ui = await run.launch()
    await ui.until(`document.body.innerText.includes('Chat #1')`)
    // Its chat tab is still in the project's layout (not reopened by a click).
    const chats = await ui.evaluate<number>(`Object.values(JSON.parse(localStorage.getItem('layouts') ?? '{}')).flatMap((one) => one.groups.flatMap((group) => group.tabs)).filter((tab) => tab.kind === 'chat').length`)
    expect(chats).toBe(1)
    await ui.quit()
  })

  it('loads the window again when its page crashes, and traces it', async () => {
    run.model.script([{ text: 'hi' }])
    const ui = await session()
    await ui.send('Hello')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('hi')`)
    // No answer comes from a page that crashes.
    await ui.call('Page.crash').catch(() => undefined)
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`, 20_000)
    await ui.click('button', 'Chat #1')
    await ui.until(`document.body.innerText.includes('hi')`)
    const log = readFileSync(join(run.root, 'state', 'mokaccino', 'mokaccino.log'), 'utf8')
    expect(log).toMatch(/\[window\] the page is gone: crashed/)
    await ui.quit()
  })
})
