/** A project's files: quick open, the editor, the tree, the repository. */
import { execFileSync } from 'node:child_process'
import { chmodSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CTRL, run, session, useApp } from './smoke-env'

useApp()

describe('the app', () => {
  it('opens a file by quick open, and Ctrl+S saves it in place', async () => {
    const file = join(run.projects[0]!, 'notes.ts')
    writeFileSync(file, 'export const a = 1\n')
    const ui = await session()
    await ui.key('e', 'KeyE', 69, CTRL)
    await ui.until(`document.querySelector('[role=dialog] input[aria-label="File"]')`)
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
    await ui.click('nav[aria-label="Panels"] button', 'History')
    await ui.until(`document.querySelector('[aria-label=History] [role=option]')`)
    await ui.click('[aria-label=History] [role=option]', 'Uncommitted')
    await ui.until(`['fresh.txt', 'kept.txt'].every((name) => document.querySelector('[aria-label="Files changed"]')?.textContent.includes(name))`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('names a new file in the tree: Enter makes it, Escape drops it; the empty file is edited', async () => {
    const ui = await session()
    const tree = `document.querySelector('[role=tree][aria-label=Files]')`
    const field = `document.querySelector('input[aria-label="New file name"]')`
    const newFile = async () => {
      await ui.evaluate(`${tree}.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 900, clientY: 300 }))`)
      await ui.until(`[...document.querySelectorAll('button, [role=menuitem]')].some((one) => one.textContent.includes('New file'))`)
      await ui.click('button, [role=menuitem]', 'New file')
      await ui.until(field)
    }
    await ui.click('nav[aria-label="Panels"] button', 'Files')
    await ui.until(tree)
    // Enter used to end the field by reading a value already gone: "Something failed", no file, the field stuck.
    await newFile()
    await ui.call('Input.insertText', { text: 'made.txt' })
    await ui.key('Enter', 'Enter', 13)
    await ui.until(`!${field}`)
    // The field goes as Enter ends it; the file is made after.
    await expect.poll(() => readdirSync(run.projects[0]!)).toContain('made.txt')
    // Made, it opens: empty, it used to show nothing at all, so nothing to type in.
    const content = `document.querySelector('.editor-host')?.shadowRoot?.querySelector('.cm-content')`
    await ui.until(content)
    await ui.evaluate(`${content}.focus()`)
    await ui.call('Input.insertText', { text: 'first line\n' })
    await ui.key('s', 'KeyS', 83, CTRL)
    await expect.poll(() => readFileSync(join(run.projects[0]!, 'made.txt'), 'utf8')).toBe('first line\n')
    await newFile()
    await ui.call('Input.insertText', { text: 'dropped.txt' })
    await ui.key('Escape', 'Escape', 27)
    await ui.until(`!${field}`)
    expect(readdirSync(run.projects[0]!)).not.toContain('dropped.txt')
    expect(await ui.shows('Something failed')).toBe(false)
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

  it('runs a command from the palette, the last ones first; > or not switches to the files', async () => {
    writeFileSync(join(run.projects[0]!, 'notes.ts'), 'x\n')
    const ui = await session()
    const rows = `[...document.querySelectorAll('[role=listbox][aria-label=Commands] [role=option]')].map((row) => row.textContent)`
    await ui.key('p', 'KeyP', 80, CTRL)
    await ui.until(`document.querySelector('[role=dialog] input[aria-label="Command"]')?.value === '>'`)
    await ui.call('Input.insertText', { text: 'pan hist' })
    await ui.until(`${rows}[0]?.includes('History')`)
    await ui.key('Enter', 'Enter', 13)
    await ui.until(`document.querySelector('nav[aria-label="Panels"] [aria-pressed="true"]')?.getAttribute('aria-label') === 'History'`)
    // Again: the one run last comes first; a shortcut is shown beside its command.
    await ui.key('p', 'KeyP', 80, CTRL)
    await ui.until(`${rows}.length > 5`)
    expect(await ui.evaluate<string>(`${rows}[0]`)).toContain('History')
    expect(await ui.evaluate<string[]>(rows)).toEqual(expect.arrayContaining([expect.stringMatching(/Show or hide the panel.*Ctrl\+B/)]))
    // One that cannot run now is listed, dimmed, and says why when picked.
    await ui.key('Escape', 'Escape', 27)
    await ui.key('p', 'KeyP', 80, CTRL)
    await ui.call('Input.insertText', { text: 'stop the turn' })
    await ui.until(`${rows}[0]?.includes('No turn is running')`)
    await ui.key('Enter', 'Enter', 13)
    await ui.until(`document.querySelector('[role=dialog] [role=alert]')?.textContent.includes('No turn is running')`)
    await ui.call('Input.insertText', { text: '' })
    await ui.evaluate(`(() => { const input = document.querySelector('[role=dialog] input'); input.value = '>'; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
    // The > erased: the project's files.
    await ui.key('Backspace', 'Backspace', 8)
    await ui.until(`document.querySelector('[role=listbox][aria-label=Files]')?.textContent.includes('notes.ts')`)
    await ui.key('Escape', 'Escape', 27)
    await ui.until(`!document.querySelector('[role=dialog][aria-label="Open a file"]')`)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })

  it('opens files as a preview the next one replaces, kept once used', async () => {
    for (const name of ['a.txt', 'b.txt', 'c.txt']) writeFileSync(join(run.projects[0]!, name), `${name}\n`)
    const ui = await session()
    const tabs = `[...document.querySelectorAll('[role=tab]')].map((tab) => tab.textContent.trim() + (tab.querySelector('.italic') ? '*' : ''))`
    await ui.click('nav[aria-label="Panels"] button', 'Files')
    await ui.until(`document.querySelector('[role=treeitem]')`)
    const open = (name: string) => ui.click('[role=treeitem]', name)
    await open('a.txt')
    await ui.until(`${tabs}.includes('a.txt*')`)
    // The next file takes the preview's place.
    await open('b.txt')
    await ui.until(`${tabs}.includes('b.txt*') && !${tabs}.some((tab) => tab.startsWith('a.txt'))`)
    // A double click on its tab keeps it; the next one opens beside.
    await ui.evaluate(`[...document.querySelectorAll('[role=tab]')].find((tab) => tab.textContent.includes('b.txt')).dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`)
    await open('c.txt')
    await ui.until(`${tabs}.includes('b.txt') && ${tabs}.includes('c.txt*')`)
    // Edited: kept.
    const content = `document.querySelector('.editor-host')?.shadowRoot?.querySelector('.cm-content')`
    await ui.until(`${content}?.textContent.includes('c.txt')`)
    await ui.evaluate(`${content}.focus()`)
    await ui.call('Input.insertText', { text: 'more ' })
    await ui.until(`${tabs}.includes('c.txt')`)
    await open('a.txt')
    await ui.until(`${tabs}.includes('a.txt*')`)
    expect((await ui.evaluate<string[]>(tabs)).filter((tab) => tab.endsWith('.txt') || tab.endsWith('.txt*'))).toEqual(['b.txt', 'c.txt', 'a.txt*'])
    expect(ui.errors).toEqual([])
    await ui.quit()
  })
})
