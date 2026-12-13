/** Settings: the project's sandbox, moka's config. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CTRL, run, session, useApp } from './smoke-env'

useApp()

describe('the app', () => {
  it("chooses the project's sandbox: new chats start in it", async () => {
    const config = join(run.root, 'xdg-config', 'mokaccino', 'moka')
    mkdirSync(join(config, 'sandboxes'), { recursive: true })
    writeFileSync(join(config, 'sandboxes', 'wrap.toml'), 'type = "bubblewrap"\n')
    const ui = await session()
    await ui.until(`document.body.innerText.includes('no sandbox')`)
    await ui.click('nav[aria-label="Panels"] button', 'Sandboxes')
    // The project's default: none yet; its terminals cannot follow it then.
    const picker = `document.querySelector('aside[aria-label="Sandboxes"] [aria-label="Default sandbox"]')`
    await ui.until(`${picker} && !${picker}.disabled && [...${picker}.options].some((o) => o.value === 'wrap')`)
    expect(await ui.evaluate(`${picker}.value`)).toBe('')
    expect(await ui.evaluate(`!!document.querySelector('aside[aria-label="Sandboxes"] [aria-label="No default sandbox"]')`)).toBe(true)
    const box = `document.querySelector('aside[aria-label="Sandboxes"] [role=switch][aria-label="Sandbox new terminals"]')`
    expect(await ui.evaluate(`${box}.getAttribute('aria-checked')`)).toBe('false')
    const shield = `document.querySelector('[aria-label="Projects and sessions"] [aria-label="Default sandbox: wrap"]')`
    expect(await ui.evaluate(`!!${shield}`)).toBe(false)
    // None: slashed after the name, red as it is the project shown.
    expect(await ui.evaluate<string>(`document.querySelector('[aria-label="Projects and sessions"] [aria-label="No default sandbox"]')?.getAttribute('class') ?? ''`)).toContain('text-failed')
    // None yet: the strip's icon red (and slashed).
    expect(await ui.evaluate(`!!document.querySelector('nav[aria-label="Panels"] [aria-label="Sandboxes"] .text-failed')`)).toBe(true)
    await ui.evaluate(`(() => { const s = ${picker}; s.value = 'wrap'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    // moka keeps it, in the project's own file.
    const projects = join(config, 'projects')
    await expect
      .poll(() => readdirSync(projects).map((key) => readFileSync(join(projects, key, 'project.toml'), 'utf8')).join(''))
      .toContain('active = "wrap"')
    await ui.until(`${picker}.value === 'wrap'`)
    await ui.until(`!!document.querySelector('aside[aria-label="Sandboxes"] [aria-label="A default sandbox"]')`)
    // Said in the sidebar, after the project's name (lit: it is the one shown), and by the strip's icon.
    await ui.until(`${shield}?.getAttribute('class').includes('text-done')`)
    expect(await ui.evaluate(`!!document.querySelector('nav[aria-label="Panels"] [aria-label="Sandboxes"] .text-done')`)).toBe(true)
    // Its terminals: on this machine unless asked; asked, Ctrl+` opens one in it.
    expect(await ui.evaluate(`${box}.getAttribute('aria-checked')`)).toBe('false')
    await ui.evaluate(`${box}.click()`)
    await ui.until(`${box}.getAttribute('aria-checked') === 'true'`)
    await ui.key('`', 'Backquote', 192, CTRL)
    await ui.until(`[...document.querySelectorAll('[title]')].some((one) => one.title === 'Terminal, in the sandbox wrap')`)
    await ui.click('button', 'New session in alpha')
    await ui.until(`document.body.innerText.includes('Chat #2')`)
    await ui.until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'wrap')`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it("shows moka's config as the files are now, and never saves over a change unasked", async () => {
    const sandboxes = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    await ui.key(',', 'Comma', 188, CTRL)
    await ui.until(`document.querySelector('nav[aria-label="Settings"]')`)
    await ui.click('nav[aria-label="Settings"] button', 'Sandboxes')
    await ui.until(`document.body.innerText.includes('New sandbox')`)
    // The agent of a setup session writes one: the page shows it.
    writeFileSync(join(sandboxes, 'agentbox.toml'), 'type = "bubblewrap"\n')
    await ui.until(`document.body.innerText.includes('agentbox')`)
    // A change in the form, then another on disk: said, and Revert takes the files.
    await ui.click('button', 'New sandbox')
    await ui.click('[role=menuitem]', 'Empty')
    await ui.until(`document.body.innerText.includes('Unsaved changes')`)
    writeFileSync(join(sandboxes, 'second.toml'), 'type = "bubblewrap"\n')
    await ui.until(`document.body.innerText.includes('The files changed on disk since')`)
    await ui.click('button', 'Revert')
    await ui.until(`document.body.innerText.includes('second') && !document.body.innerText.includes('The files changed on disk')`)
    expect(readdirSync(sandboxes).sort()).toEqual(['agentbox.toml', 'second.toml'])
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('edits a sandbox as a form or as its file, the same draft; a file that does not read holds the save; the agent asked in place', async () => {
    const sandboxes = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    writeFileSync(join(sandboxes, 'box.toml'), '# mine\ntype = "podman"\nimage = "moka-box"\ndockerfile = "box.Containerfile"\nnetwork = false\n')
    writeFileSync(join(sandboxes, 'box.Containerfile'), 'FROM python:3.12-slim\n')
    const ui = await session()
    await ui.key(',', 'Comma', 188, CTRL)
    await ui.click('nav[aria-label="Settings"] button', 'Sandboxes')
    await ui.until(`document.querySelector('[role=listbox][aria-label=Sandboxes] [role=option]')?.textContent.includes('box')`)
    const tab = (name: string) => ui.click('[role=tablist][aria-label=View] [role=tab]', name)
    // Its file, comments and all, as on disk.
    await tab('box.toml')
    const editor = `([...document.querySelectorAll('*')].map((one) => one.shadowRoot?.querySelector('.cm-content')).find(Boolean))`
    await ui.until(`${editor}?.textContent.includes('# mine')`)
    // Typed there: the form follows.
    const type = async (text: string) => {
      await ui.evaluate(`${editor}.focus()`)
      await ui.key('End', 'End', 35, CTRL)
      await ui.call('Input.insertText', { text })
    }
    await type('description = "typed"\n')
    await tab('Settings')
    await ui.until(`document.querySelector('[aria-label=Description]')?.value === 'typed'`)
    // Not TOML: said, and Save waits.
    await tab('box.toml')
    await ui.until(`${editor}?.textContent.includes('typed')`)
    await type('broken = = 1')
    await ui.until(`document.body.innerText.includes('Save waits until it reads')`)
    await ui.until(`[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Save')?.disabled === true`)
    // The build file, its own view.
    await tab('box.Containerfile')
    await ui.until(`${editor}?.textContent.includes('FROM python:3.12-slim')`)
    // The agent asked: a setup session, the request sent.
    await ui.click('button', 'Revert')
    await ui.call('Input.insertText', { text: '' })
    await ui.evaluate(`(() => { const input = document.querySelector('[aria-label="Ask the agent"]'); input.value = 'add ffmpeg'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await ui.click('button', 'Ask')
    await ui.until(`document.body.innerText.includes('Change the sandbox box: add ffmpeg')`)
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
