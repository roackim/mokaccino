/** Settings: the project's sandbox, moka's config. */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
    const shield = `document.querySelector('[aria-label="Projects and sessions"] [aria-label^="Runs in wrap"]')`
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
    // Said in the sidebar, after the project's name (lit: it is the one shown), and by the strip's icon.
    await ui.until(`${shield}?.getAttribute('class').includes('text-done')`)
    expect(await ui.evaluate(`!!document.querySelector('nav[aria-label="Panels"] [aria-label="Sandboxes"] .text-done')`)).toBe(true)
    // bubblewrap: inactive until started by hand or used; Start, then Stop.
    const button = (label: string) => `[...${panel}.querySelectorAll('button')].find((b) => b.textContent.trim() === '${label}')`
    await ui.until(`${panel}.innerText.includes('inactive') && ${button('Start')}`)
    await ui.evaluate(`${button('Start')}.click()`)
    await ui.until(`!${panel}.innerText.includes('inactive') && ${panel}.innerText.includes('active') && ${button('Stop')}`)
    await ui.until(`${shield}?.getAttribute('class').includes('fill-current')`)
    await ui.evaluate(`${button('Stop')}.click()`)
    await ui.until(`${panel}.innerText.includes('inactive')`)
    // Its terminals start in it: Ctrl+` opens one there, and it is in use.
    await ui.key('`', 'Backquote', 192, CTRL)
    await ui.until(`[...document.querySelectorAll('[title]')].some((one) => one.title === 'Terminal, in the sandbox wrap')`)
    await ui.until(`${panel}.innerText.includes('1 terminal')`)
    // Stopped with a terminal in it: asked first, then its tab stays, saying so.
    await ui.evaluate(`${button('Stop')}.click()`)
    await ui.until(`${panel}.innerText.includes('Interrupts 1 terminal')`)
    await ui.evaluate(`${button('Stop anyway')}.click()`)
    await ui.until(`document.body.innerText.includes('Sandbox wrap stopped')`)
    await ui.click('button', 'Reopen')
    await ui.until(`!document.body.innerText.includes('Sandbox wrap stopped')`)
    await ui.click('button', 'New session in alpha')
    await ui.until(`document.body.innerText.includes('Chat #2')`)
    await ui.until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'wrap')`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('edits a sandbox in its tab: the form or its file, one draft, saved alone; a change on disk said; a new one saved', async () => {
    const sandboxes = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    writeFileSync(join(sandboxes, 'box.toml'), '# mine\ntype = "podman"\nimage = "moka-box"\ndockerfile = "box.Containerfile"\nnetwork = false\n')
    writeFileSync(join(sandboxes, 'box.Containerfile'), 'FROM python:3.12-slim\n')
    writeFileSync(join(sandboxes, 'other.toml'), 'type = "bubblewrap"\n')
    const ui = await session()
    // The panel lists them; a click opens one in its tab. Settings has no Sandboxes page any more.
    await ui.click('nav[aria-label="Panels"] button', 'Sandboxes')
    await ui.until(`document.querySelector('aside[aria-label="Sandboxes"]')?.innerText.includes('box')`)
    await ui.evaluate(`document.querySelector('aside[aria-label="Sandboxes"] button[title="box"]').click()`)
    const tab = (name: string) => ui.click('[role=tablist][aria-label=View] [role=tab]', name)
    await ui.until(`document.querySelector('[role=tablist][aria-label=View]')`)
    const editor = `([...document.querySelectorAll('*')].map((one) => one.shadowRoot?.querySelector('.cm-content')).find(Boolean))`
    const type = async (text: string) => {
      await ui.evaluate(`${editor}.focus()`)
      await ui.key('End', 'End', 35, CTRL)
      await ui.call('Input.insertText', { text })
    }
    const button = (label: string) => `[...document.querySelectorAll('main button')].find((b) => b.textContent.trim() === '${label}')`
    // Its file as on disk, comments and all; typed there, the form follows.
    await tab('box.toml')
    await ui.until(`${editor}?.textContent.includes('# mine')`)
    await type('description = "typed"\n')
    await tab('Settings')
    await ui.until(`document.querySelector('[aria-label=Description]')?.value === 'typed'`)
    // Not TOML: said, and Save waits.
    await tab('box.toml')
    await type('broken = = 1')
    await ui.until(`document.body.innerText.includes('Save waits until it reads') && ${button('Save')}?.disabled === true`)
    await ui.evaluate(`${button('Revert')}.click()`)
    await ui.until(`!${button('Save')}`)
    // What the tools see, edited: a folder added (its inside follows its host path), a variable.
    await tab('Settings')
    await ui.evaluate(`${button('Add a folder')}.click()`)
    const typeIn = (selector: string, text: string) =>
      ui.evaluate(`(() => { const all = document.querySelectorAll('${selector}'); const f = all[all.length - 1]; f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await typeIn('[aria-label="From this machine"]', '/opt/tools')
    await ui.until(`[...document.querySelectorAll('[aria-label="Inside"]')].at(-1).value === '/opt/tools' && !!${button('Save')}`)
    // Changed on disk meanwhile: said; Save over writes it, the other sandbox untouched.
    writeFileSync(join(sandboxes, 'box.toml'), 'type = "podman"\nimage = "moka-box"\ndockerfile = "box.Containerfile"\nnetwork = true\n')
    await ui.until(`document.body.innerText.includes('Changed on disk meanwhile') && !!${button('Save over')}`)
    await ui.evaluate(`${button('Save over')}.click()`)
    // Written as moka's base_args: its own flags and the folder.
    await expect.poll(() => readFileSync(join(sandboxes, 'box.toml'), 'utf8')).toContain('base_args')
    expect(readFileSync(join(sandboxes, 'box.toml'), 'utf8')).toMatch(/"-v",\s*"\/opt\/tools:\/opt\/tools:ro"/)
    expect(readFileSync(join(sandboxes, 'other.toml'), 'utf8')).toBe('type = "bubblewrap"\n')
    // A new one, from the panel's +: its tab, saved under its name.
    await ui.evaluate(`document.querySelector('[aria-label="New sandbox"]').click()`)
    await ui.click('[role=menuitem]', 'Empty')
    await ui.until(`!!${button('Save')} && document.querySelector('[aria-label="Sandbox name"]')?.value === 'box-2'`)
    await ui.evaluate(`${button('Save')}.click()`)
    await expect.poll(() => readdirSync(sandboxes).filter((file) => file.endsWith('.toml')).sort()).toEqual(['box-2.toml', 'box.toml', 'other.toml'])
    // Saved: the tab is the sandbox's now (its file), no longer a new one.
    await ui.until(`localStorage.getItem('layouts').includes('sandboxes/box-2.toml') && !${button('Save')} && !${button('Saving…')}`)
    // The agent, asked about it: a setup session, the request sent.
    await ui.evaluate(`(() => { const input = document.querySelector('[aria-label="Ask the agent"]'); input.value = 'add ffmpeg'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    await ui.evaluate(`${button('Ask')}.click()`)
    await ui.until(`document.body.innerText.includes('Change the sandbox box-2: add ffmpeg')`)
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
