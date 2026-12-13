/** The history: the graph, a commit opened, two compared, the uncommitted changes; read only. */
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { run, session, useApp } from './smoke-env'

useApp()

/** A repository in alpha: two commits on main, a branch merged, a change not committed and a new file. */
function repository(): void {
  const project = run.projects[0]!
  const git = (...args: string[]) =>
    execFileSync('git', ['-C', project, ...args], { stdio: 'ignore', env: { ...process.env, GIT_AUTHOR_NAME: 'Ada', GIT_AUTHOR_EMAIL: 'a@a', GIT_COMMITTER_NAME: 'Ada', GIT_COMMITTER_EMAIL: 'a@a' } })
  git('init', '-q', '-b', 'main')
  mkdirSync(join(project, 'src'))
  writeFileSync(join(project, 'src', 'app.ts'), 'export const a = 1\n')
  git('add', '.')
  git('commit', '-q', '-m', 'First commit')
  writeFileSync(join(project, 'src', 'app.ts'), 'export const a = 2\n')
  git('commit', '-qam', 'Change a\n\nWhy it changed.')
  git('checkout', '-q', '-b', 'feat')
  writeFileSync(join(project, 'src', 'feat.ts'), 'export const feat = true\n')
  git('add', '.')
  git('commit', '-q', '-m', 'Add the feature')
  git('checkout', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'Merge feat', 'feat')
  writeFileSync(join(project, 'src', 'app.ts'), 'export const a = 3\n')
  writeFileSync(join(project, 'notes.md'), 'a note\n')
}

describe('the app', () => {
  it('shows the history, opens a commit, compares two, and the uncommitted changes', async () => {
    repository()
    const ui = await session()
    const rows = `[...document.querySelectorAll('[aria-label=History] [role=option]')]`
    const diff = `document.querySelector('.tab-view .code-view')?.textContent ?? ''`
    const tabs = `[...document.querySelectorAll('[role=tab]')].map((tab) => tab.textContent.trim() + (tab.querySelector('.italic') ? '*' : ''))`
    await ui.click('nav[aria-label="Panels"] button', 'History')
    await ui.until(`${rows}.length === 5`)
    expect(await ui.evaluate<string[]>(`${rows}.map((row) => row.textContent.replace(/just now|\\d+ (min|h) ago/, '').trim())`)).toEqual([
      'Uncommitted changes',
      'mainMerge feat',
      'featAdd the feature',
      'Change a',
      'First commit',
    ])
    // A click: the commit against its parent, in a preview tab.
    await ui.click('[aria-label=History] [role=option]', 'Change a')
    await ui.until(`${diff}.includes('export const a = 2')`)
    expect(await ui.evaluate<string[]>(tabs)).toContain(`${await ui.evaluate<string>(`${rows}[3].dataset.hash.slice(0, 7)`)}*`)
    // The next one takes its place.
    await ui.click('[aria-label=History] [role=option]', 'Add the feature')
    await ui.until(`${diff}.includes('export const feat = true')`)
    expect((await ui.evaluate<string[]>(tabs)).filter((tab) => tab.endsWith('*'))).toHaveLength(1)
    // Right-click First commit, "Compare with" the one open: that one is the reference.
    await ui.evaluate(`${rows}[4].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 200, clientY: 300 }))`)
    await ui.until(`[...document.querySelectorAll('button, [role=menuitem]')].some((one) => one.textContent.includes('Compare with'))`)
    await ui.click('button, [role=menuitem]', 'Compare with')
    await ui.until(`document.querySelector('[aria-label="Files changed"]')?.textContent.includes('feat.ts')`)
    expect(await ui.evaluate<string>(`document.querySelector('[aria-label="Files changed"]').textContent`)).toContain('app.ts')
    expect(await ui.evaluate<string>(`${rows}[2].textContent + '|' + ${rows}[4].textContent`)).toMatch(/^base.*\|compared/)
    // Picking another file keeps the tab, and the view: the same list, not one made again (nothing read anew, no blank).
    await ui.evaluate(`document.querySelector('[aria-label="Files changed"]').dataset.was = 'here'`)
    await ui.click('[aria-label="Files changed"] [role=option]', 'app.ts')
    await ui.until(`${diff}.includes('export const a = 2')`)
    expect(await ui.evaluate(`document.querySelector('[aria-label="Files changed"]').dataset.was`)).toBe('here')
    expect((await ui.evaluate<string[]>(tabs)).some((tab) => tab.includes('→') && !tab.endsWith('*'))).toBe(true)
    // The uncommitted changes: the new file whole, the change against HEAD.
    await ui.click('[aria-label=History] [role=option]', 'Uncommitted')
    await ui.until(`document.querySelector('[aria-label="Files changed"]')?.textContent.includes('notes.md')`)
    await ui.until(`${diff}.includes('a note')`)
    await ui.click('[aria-label="Files changed"] [role=option]', 'app.ts')
    await ui.until(`${diff}.includes('export const a = 3')`)
    // The Changes panel opens the same tab, on the file clicked.
    await ui.click('nav[aria-label="Panels"] button', 'Changes')
    await ui.until(`document.body.innerText.includes('notes.md')`)
    await ui.click('button', 'notes.md')
    await ui.until(`${diff}.includes('a note')`)
    expect((await ui.evaluate<string[]>(tabs)).filter((tab) => tab.startsWith('Uncommitted'))).toHaveLength(1)
    expect(ui.errors).toEqual([])
    await ui.quit()
  })
})
