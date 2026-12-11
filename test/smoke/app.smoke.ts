/**
 * The app itself, headless (scripts/headless.ts: no window on screen), with
 * the real moka and the fake model: what the core tests cannot reach, the
 * window. `npm run smoke` builds the app first.
 */
import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { headless, words } from '../../scripts/headless'

type Run = Awaited<ReturnType<typeof headless>>
type Ui = Awaited<ReturnType<Run['launch']>>

const CTRL = 2
let run: Run

beforeEach(async () => {
  run = await headless({ projects: ['alpha'] })
})

afterEach(async () => {
  await run.dispose()
})

/** The app, a session started in alpha. */
async function session(): Promise<Ui> {
  const ui = await run.launch()
  await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
  await ui.click('button', 'New session in alpha')
  await ui.until(`document.querySelector('textarea')`)
  return ui
}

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

  it('opens a file by quick open, and Ctrl+S saves it in place', async () => {
    const file = join(run.projects[0]!, 'notes.ts')
    writeFileSync(file, 'export const a = 1\n')
    const ui = await session()
    await ui.key('e', 'KeyE', 69, CTRL)
    await ui.until(`document.querySelector('input[placeholder="Open a file of the project"]')`)
    await ui.call('Input.insertText', { text: 'notes' })
    await ui.until(`document.body.innerText.includes('notes.ts')`)
    await ui.key('Enter', 'Enter', 13)
    // The editor is in a shadow root of its own.
    const content = `document.querySelector('.editor-host')?.shadowRoot?.querySelector('.cm-content')`
    await ui.until(`${content}?.textContent.includes('export const a = 1')`)
    await ui.evaluate(`${content}.focus()`)
    await ui.key('End', 'End', 35, CTRL)
    await ui.call('Input.insertText', { text: 'export const b = 2\n' })
    await ui.key('s', 'KeyS', 83, CTRL)
    await expect.poll(() => readFileSync(file, 'utf8')).toBe('export const a = 1\nexport const b = 2\n')
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it("lists what changed in the project's repository", async () => {
    const project = run.projects[0]!
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', project, ...args], { stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' } })
    writeFileSync(join(project, 'kept.txt'), 'one\n')
    git('init', '-q', '-b', 'main')
    git('add', 'kept.txt')
    git('commit', '-q', '-m', 'one')
    writeFileSync(join(project, 'kept.txt'), 'two\n')
    writeFileSync(join(project, 'fresh.txt'), 'new\n')
    const ui = await session()
    await ui.click('button', 'Changes')
    await ui.until(`document.body.innerText.includes('fresh.txt') && document.body.innerText.includes('kept.txt')`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it("chooses the project's sandbox: new chats start in it", async () => {
    const config = join(run.root, 'xdg-config', 'mokaccino', 'moka')
    mkdirSync(join(config, 'sandboxes'), { recursive: true })
    writeFileSync(join(config, 'sandboxes', 'wrap.toml'), 'type = "bubblewrap"\n')
    const ui = await session()
    await ui.until(`document.body.innerText.includes('no sandbox')`)
    await ui.click('button', 'Role & sandbox')
    const picker = `document.querySelector('[aria-label="The project\\'s sandbox"]')`
    await ui.until(`${picker} && !${picker}.disabled && [...${picker}.options].some((o) => o.value === 'wrap')`)
    expect(await ui.evaluate(`${picker}.value`)).toBe('')
    await ui.evaluate(`(() => { const s = ${picker}; s.value = 'wrap'; s.dispatchEvent(new Event('change', { bubbles: true })) })()`)
    // moka keeps it, in the project's own file.
    const projects = join(config, 'projects')
    await expect
      .poll(() => readdirSync(projects).map((key) => readFileSync(join(projects, key, 'project.toml'), 'utf8')).join(''))
      .toContain('active = "wrap"')
    await ui.until(`${picker}.value === 'wrap'`)
    await ui.click('button', 'New session in alpha')
    await ui.until(`document.body.innerText.includes('Chat #2')`)
    await ui.until(`[...document.querySelectorAll('button')].some((b) => b.textContent.trim() === 'wrap')`)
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

  it("shows moka's config as the files are now, and never saves over a change unasked", async () => {
    const sandboxes = join(run.root, 'xdg-config', 'mokaccino', 'moka', 'sandboxes')
    mkdirSync(sandboxes, { recursive: true })
    const ui = await run.launch()
    await ui.until(`document.querySelector('[aria-label="New session in alpha"]')`)
    await ui.key(',', 'Comma', 188, CTRL)
    await ui.until(`document.querySelector('nav[aria-label="Settings"]')`)
    await ui.click('nav[aria-label="Settings"] button', 'Sandboxes')
    await ui.until(`document.body.innerText.includes('Add a sandbox')`)
    // The agent of a setup session writes one: the page shows it.
    writeFileSync(join(sandboxes, 'agentbox.toml'), 'type = "bubblewrap"\n')
    await ui.until(`document.body.innerText.includes('agentbox')`)
    // A change in the form, then another on disk: said, and Revert takes the files.
    await ui.click('button', 'Add a sandbox')
    await ui.until(`document.body.innerText.includes('Unsaved changes')`)
    writeFileSync(join(sandboxes, 'second.toml'), 'type = "bubblewrap"\n')
    await ui.until(`document.body.innerText.includes('The files changed on disk since')`)
    await ui.click('button', 'Revert')
    await ui.until(`document.body.innerText.includes('second') && !document.body.innerText.includes('The files changed on disk')`)
    expect(readdirSync(sandboxes).sort()).toEqual(['agentbox.toml', 'second.toml'])
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('says a failed call in a notice, and a listing that fails in quick open', async () => {
    run.model.script([{ text: 'hi' }])
    const ui = await session()
    await ui.send('Hello')
    await ui.until(`!document.querySelector('[aria-label="Stop the running turn"]') && document.body.innerText.includes('hi')`)
    // The session's folder cannot be written: the rename fails, and says so.
    const sessions = join(run.root, 'state', 'mokaccino', 'sessions')
    const folder = join(sessions, readdirSync(sessions)[0]!)
    chmodSync(folder, 0o500)
    try {
      await ui.click('button', 'Rename')
      await ui.until(`document.querySelector('[aria-label="Session title"]')`)
      await ui.call('Input.insertText', { text: 'Another name' })
      await ui.key('Enter', 'Enter', 13)
      await ui.until(`[...document.querySelectorAll('[role="alert"]')].some((one) => one.textContent.includes('Not renamed'))`)
    } finally {
      chmodSync(folder, 0o700)
    }
    // The project's folder gone: quick open says the listing failed, not "No file matches".
    renameSync(run.projects[0]!, `${run.projects[0]!}.away`)
    try {
      await ui.key('e', 'KeyE', 69, CTRL)
      await ui.until(`document.body.innerText.includes('Cannot list the files')`)
    } finally {
      renameSync(`${run.projects[0]!}.away`, run.projects[0]!)
    }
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

  it('keeps the blocks of a streaming reply once done: a selection in them stays', async () => {
    const text = 'First paragraph, done early.\n\n```ts\nconst a = 1\n```\n\n' + 'and more words '.repeat(200) + '\n\nThe end.'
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
