/** Settings: the project's sandbox and the sandboxes' panel, moka's config. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CTRL, run, session, useApp } from './smoke-env'

useApp()

describe('the app', () => {
  it("chooses the sandbox the project runs in: new chats and terminals start in it; started and stopped", async () => {
    const config = join(run.root, 'xdg-config', 'mokaccino', 'moka')
    mkdirSync(join(config, 'sandboxes'), { recursive: true })
    writeFileSync(join(config, 'sandboxes', 'wrap.toml'), 'type = "bubblewrap"\n')
    const ui = await session()
    await ui.until(`document.body.innerText.includes('no sandbox')`)
    await ui.click('nav[aria-label="Panels"] button', 'Sandboxes')
    const panel = `document.querySelector('aside[aria-label="Sandboxes"]')`
    // None yet.
    const picker = `${panel}.querySelector('[aria-label="The sandbox the project runs in"]')`
    await ui.until(`${picker} && !${picker}.disabled && [...${picker}.options].some((o) => o.value === 'wrap')`)
    expect(await ui.evaluate(`${picker}.value`)).toBe('')
    expect(await ui.evaluate(`!!${panel}.querySelector('[aria-label="No sandbox"]')`)).toBe(true)
    const shield = `document.querySelector('[aria-label="Projects and sessions"] [aria-label^="Sandbox wrap"]')`
    expect(await ui.evaluate(`!!${shield}`)).toBe(false)
    // None: slashed after the name, red as it is the project shown; the strip's icon too.
    expect(await ui.evaluate<string>(`document.querySelector('[aria-label="Projects and sessions"] [aria-label="No sandbox"]')?.getAttribute('class') ?? ''`)).toContain('text-failed')
    expect(await ui.evaluate(`!!document.querySelector('nav[aria-label="Panels"] [aria-label="Sandboxes"] .text-failed')`)).toBe(true)
    await ui.evaluate(`(() => { const s = ${picker}; s.value = 'wrap'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    // moka keeps it, in the project's own file.
    const projects = join(config, 'projects')
    await expect
      .poll(() => readdirSync(projects).map((key) => readFileSync(join(projects, key, 'project.toml'), 'utf8')).join(''))
      .toContain('active = "wrap"')
    await ui.until(`${picker}.value === 'wrap'`)
    await ui.until(`!!${panel}.querySelector('[aria-label="A sandbox"]')`)
    // Said in the sidebar, after the project's name, and by the strip's icon: muted, an outline, while it does not run.
    const strip = `document.querySelector('nav[aria-label="Panels"] [aria-label="Sandboxes"] svg')`
    await ui.until(`${shield}?.getAttribute('class').includes('text-muted')`)
    expect(await ui.evaluate<string>(`${strip}.getAttribute('class')`)).toContain('text-muted')
    // bubblewrap: inactive until started by hand or used; Start, then Stop (its line under the picker, a button by name).
    const button = (label: string, within = panel) =>
      `[...${within}.querySelectorAll('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent.trim()) === '${label}')`
    await ui.until(`${panel}.innerText.includes('Inactive') && ${button('Start')}`)
    await ui.evaluate(`${button('Start')}.click()`)
    await ui.until(`${panel}.innerText.includes('Active') && ${button('Stop')}`)
    // Green and filled only while it runs: the sidebar's shield and the strip's icon.
    await ui.until(`${shield}?.getAttribute('class').includes('text-done') && ${shield}.getAttribute('class').includes('fill-current')`)
    expect(await ui.evaluate<string>(`${strip}.getAttribute('class')`)).toContain('text-done')
    expect(await ui.evaluate<string>(`${shield}.getAttribute('aria-label')`)).toBe('Sandbox wrap: active')
    await ui.evaluate(`${button('Stop')}.click()`)
    await ui.until(`${panel}.innerText.includes('Inactive')`)
    await ui.until(`${shield}?.getAttribute('class').includes('text-muted')`)
    // Its right-click: what it runs, Start first; nothing that cannot be done now (a terminal: stopped), no managing.
    await ui.evaluate(`document.querySelector('[data-shield]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }))`)
    await ui.until(`document.querySelector('[role=menu] button')`)
    const items = await ui.evaluate<string[]>(`[...document.querySelectorAll('[role=menu] button')].map((b) => b.textContent.trim())`)
    expect(items).toEqual(['Start'])
    // Each does what it says.
    await ui.click('[role=menu] button', 'Start')
    await ui.until(`${shield}?.getAttribute('class').includes('text-done')`)
    await ui.evaluate(`document.querySelector('[data-shield]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }))`)
    await ui.click('[role=menu] button', 'Stop')
    await ui.until(`${shield}?.getAttribute('class').includes('text-muted')`)
    // Its terminals start in it: Ctrl+` opens one there, and it is in use.
    await ui.key('`', 'Backquote', 192, CTRL)
    await ui.until(`[...document.querySelectorAll('[title]')].some((one) => one.title === 'Terminal, in the sandbox wrap')`)
    await ui.until(`${panel}.innerText.includes('1 terminal')`)
    // In use: Stop first, and a terminal can open.
    await ui.evaluate(`document.querySelector('[data-shield]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }))`)
    await ui.until(`document.querySelector('[role=menu] button')`)
    expect(await ui.evaluate<string[]>(`[...document.querySelectorAll('[role=menu] button')].map((b) => b.textContent.trim())`)).toEqual([
      'Stop',
      'Restart',
      'New terminal',
    ])
    await ui.key('Escape', 'Escape', 27)
    await ui.until(`!document.querySelector('[role=menu]')`)
    // Stopped with a terminal in it: asked first, then its tab stays, saying so.
    await ui.evaluate(`${button('Stop')}.click()`)
    await ui.until(`document.body.innerText.includes('Interrupts 1 terminal')`)
    await ui.evaluate(`${button('Stop anyway', 'document')}.click()`)
    await ui.until(`document.body.innerText.includes('Sandbox wrap stopped')`)
    await ui.click('button', 'Reopen')
    await ui.until(`!document.body.innerText.includes('Sandbox wrap stopped')`)
    await ui.click('button', 'New session in alpha')
    await ui.until(`document.body.innerText.includes('Chat #2')`)
    await ui.until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'wrap')`)
    // The sidebar's shield: the same, in a popover.
    await ui.evaluate(`document.querySelector('[data-shield]').click()`)
    await ui.until(`document.querySelector('[aria-label="The project\\'s sandbox"] [aria-label="The sandbox the project runs in"]')?.value === 'wrap'`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('the sandboxes in the panel: a row unfolds its files, each a tab; a copy saved; a new one and a change asked of an agent, in a chat', async () => {
    const sandboxes = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    // An image no machine has: its row says it is not built.
    writeFileSync(join(sandboxes, 'box.toml'), '# mine\ntype = "podman"\nimage = "moka-smoke-none"\ndockerfile = "box.Containerfile"\nnetwork = false\n')
    writeFileSync(join(sandboxes, 'box.Containerfile'), 'FROM python:3.12-slim\n')
    writeFileSync(join(sandboxes, 'other.toml'), 'type = "bubblewrap"\n')
    const ui = await session()
    await ui.click('nav[aria-label="Panels"] button', 'Sandboxes')
    const panel = `document.querySelector('aside[aria-label="Sandboxes"]')`
    const row = `${panel}.querySelector('[data-sandbox="box"]')`
    await ui.until(`${row}?.innerText.includes('not built')`)
    // A click on its row unfolds its files; one opens in the editor, no bar over it.
    await ui.evaluate(`${row}.click()`)
    const fileRow = (name: string) => `[...${panel}.querySelectorAll('button')].find((b) => b.textContent.trim() === '${name}')`
    await ui.until(`${fileRow('box.Containerfile')}`)
    await ui.evaluate(`${fileRow('box.Containerfile')}.click()`)
    const editor = `([...document.querySelectorAll('*')].map((one) => one.shadowRoot?.querySelector('.cm-content')).find(Boolean))`
    await ui.until(`${editor}?.textContent.includes('FROM python:3.12-slim')`)
    const main = `document.querySelector('main')`
    expect(await ui.evaluate(`${main}.innerText.includes('›')`)).toBe(false)
    await ui.evaluate(`${editor}.focus()`)
    await ui.key('End', 'End', 35, CTRL)
    await ui.call('Input.insertText', { text: 'RUN pip install rich\n' })
    await ui.key('s', 'KeyS', 83, CTRL)
    await expect.poll(() => readFileSync(join(sandboxes, 'box.Containerfile'), 'utf8')).toContain('RUN pip install rich')
    // Its right-click: no settings tab; Duplicate saves a copy and opens its file.
    const menuOn = (selector: string) =>
      ui.evaluate(`${selector}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 200 }))`)
    await menuOn(row)
    await ui.until(`document.querySelector('[role=menu] button')`)
    const items = await ui.evaluate<string[]>(`[...document.querySelectorAll('[role=menu] button')].map((b) => b.textContent.trim())`)
    expect(items).not.toContain('Settings')
    await ui.click('[role=menu] button', 'Duplicate')
    await expect.poll(() => readdirSync(sandboxes).filter((file) => file.endsWith('.toml')).sort()).toEqual(['box-copy.toml', 'box.toml', 'other.toml'])
    await ui.until(`[...document.querySelectorAll('[role=tab]')].some((tab) => tab.textContent.includes('box-copy.toml'))`)
    expect(readFileSync(join(sandboxes, 'box.toml'), 'utf8')).toMatch(/^# mine\n/)
    // Edit with an agent: a chat of its own in a tab, its input saying which sandbox; listed as any chat.
    await menuOn(row)
    await ui.click('[role=menu] button', 'Edit with an agent…')
    const input = `[...document.querySelectorAll('textarea')].find((t) => t.value === 'Change the sandbox box: ')`
    await ui.until(`${input} && document.activeElement === ${input}`)
    run.model.script([{ text: 'On it.' }])
    await ui.call('Input.insertText', { text: 'add ffmpeg' })
    await ui.key('Enter', 'Enter', 13)
    await ui.until(`${main}.innerText.includes('Change the sandbox box: add ffmpeg') && ${main}.innerText.includes('On it.')`)
    await ui.until(`[...document.querySelectorAll('[role=tab]')].some((tab) => tab.textContent.includes('Sandbox box'))`)
    await ui.until(`document.querySelector('[aria-label="Projects and sessions"]').innerText.includes('Sandbox box')`)
    // The panel's +: a new agent's chat, its input saying for which project.
    await ui.evaluate(`document.querySelector('[aria-label="New sandbox"]').click()`)
    const made = `[...document.querySelectorAll('textarea')].find((t) => t.value.startsWith('Make a sandbox for alpha ('))`
    await ui.until(`${made} && document.activeElement === ${made}`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('compacts at a share or a number of tokens, whichever first: both saved in context.toml', async () => {
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    await ui.key(',', 'Comma', 188, CTRL)
    await ui.until(`document.querySelector('nav[aria-label="Settings"]')`)
    await ui.click('nav[aria-label="Settings"] button', 'Context')
    const tokens = `document.querySelector('[aria-label="Compact after a turn, thousands of tokens"]')`
    await ui.until(`${tokens}?.value === '0'`)
    expect(await ui.evaluate(`document.querySelector('[aria-label="Compact after a turn, share of the window"]').value`)).toBe('80')
    await ui.evaluate(`(() => { const input = ${tokens}; input.value = '400'; input.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    await ui.click('button', 'Save')
    const file = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'context.toml')
    for (let tries = 0; tries < 50 && !(existsSync(file) && readFileSync(file, 'utf8').includes('compact_at_tokens')); tries++) await ui.sleep(100)
    expect(readFileSync(file, 'utf8')).toContain('compact_at_tokens = 400000')
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it("fills in a new server's key with its environment variable, and follows its type", async () => {
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    await ui.key(',', 'Comma', 188, CTRL)
    await ui.until(`document.querySelector('nav[aria-label="Settings"]')`)
    await ui.click('nav[aria-label="Settings"] button', 'Servers')
    await ui.until(`document.querySelector('[data-server]')`)
    await ui.click('button', 'Add a server')
    await ui.click('[role=menuitem]', 'DeepSeek')
    const key = `document.querySelector('[aria-label="API key"]')`
    await ui.until(`${key}?.value === '$DEEPSEEK_API_KEY'`)
    const pick = (value: string) =>
      ui.evaluate(`(() => { const s = document.querySelector('[aria-label="Server type"]'); s.value = '${value}'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    await pick('openrouter')
    await ui.until(`${key}.value === '$OPENROUTER_API_KEY'`)
    await pick('llamacpp')
    await ui.until(`${key}.value === ''`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('saves a server alone, the others keep their edits; a removal asks first; its models listed', async () => {
    const config = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'servers.toml')
    writeFileSync(config, `${readFileSync(config, 'utf8')}\n[servers.local]\ntype = "llamacpp"\nbase_url = "http://127.0.0.1:9/v1"\n`)
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    await ui.key(',', 'Comma', 188, CTRL)
    await ui.until(`document.querySelector('nav[aria-label="Settings"]')`)
    await ui.click('nav[aria-label="Settings"] button', 'Servers')
    const rows = `[...document.querySelectorAll('[data-server] > button[aria-expanded]')].map((row) => row.textContent)`
    await ui.until(`${rows}.length === 2`)
    // Unfolded, a server shows what it offers.
    await ui.click('button[aria-expanded]', 'fake')
    await ui.until(`document.querySelector('[aria-label=Models]')?.textContent.includes('fake-model')`)
    const type = (field: string, text: string) =>
      ui.evaluate(`(() => { const i = document.querySelector('[aria-label="${field}"]'); i.value = ${JSON.stringify(text)}; i.dispatchEvent(new InputEvent('input', { bubbles: true })) })()`)
    // A new server, not saved, then another unfolded: the new one stays in the list.
    await ui.click('button', 'Add a server')
    await ui.click('[role=menuitem]', 'DeepSeek')
    await ui.until(`${rows}.length === 3`)
    await ui.click('button[aria-expanded]', 'local')
    await ui.until(`document.querySelector('[aria-label="Address"]')?.value === 'http://127.0.0.1:9/v1'`)
    // local renamed and saved alone: the file has it, the new one is still not in it.
    await type('Server name', 'home')
    await ui.click('button', 'Save')
    await expect.poll(() => readFileSync(config, 'utf8')).toContain('[servers.home]')
    expect(readFileSync(config, 'utf8')).not.toContain('deepseek')
    // Saved: its row folds.
    await ui.until(`${rows}.length === 3 && ${rows}.some((row) => row.startsWith('home')) && !document.querySelector('[aria-label="Server name"]')`)
    // Removed: asked first, then gone from the file.
    await ui.click('button[aria-expanded]', 'home')
    await ui.until(`document.querySelector('[aria-label="Server name"]')?.value === 'home'`)
    await ui.click('button', 'Remove')
    await ui.until(`document.body.innerText.includes('Remove home from the file?')`)
    await ui.evaluate(`[...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Remove').at(-1).click()`)
    await expect.poll(() => readFileSync(config, 'utf8')).not.toContain('[servers.home]')
    expect(readFileSync(config, 'utf8')).toContain('[servers.fake]')
    expect(ui.errors).toEqual([])
    await ui.quit()
  })
})
