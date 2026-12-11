/**
 * The app itself, headless (scripts/headless.ts: no window on screen), with
 * the real moka and the fake model: what the core tests cannot reach, the
 * window. `npm run smoke` builds the app first.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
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
})
