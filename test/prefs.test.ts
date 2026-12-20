/** mokaccino's own settings: checked key by key, saved, read back. */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, modelKey } from '../src/shared'
import { checkPrefs, PrefsStore } from '../src/core/prefs'

const folders: string[] = []
afterEach(() => folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true })))

function file(): string {
  const folder = mkdtempSync(join(tmpdir(), 'mokaccino-prefs-'))
  folders.push(folder)
  return join(folder, 'mokaccino', 'settings.json')
}

describe('settings', () => {
  it('keep what is valid and take the default for the rest', () => {
    expect(checkPrefs(null)).toEqual(DEFAULT_PREFS)
    // The accent once named coffee is orange, its own color with it.
    expect(checkPrefs({ accent: 'coffee', accentColors: { coffee: '#ffaf24', blue: '#000080' } })).toMatchObject({
      accent: 'orange',
      accentColors: { orange: '#ffaf24', blue: '#000080' },
    })
    expect(checkPrefs({ accent: 'blue', sounds: { done: 'bell', failed: 'kazoo' } })).toMatchObject({
      accent: 'blue',
      sounds: { done: 'bell', failed: 'fall' },
    })
    expect(checkPrefs({ accent: 'brown' }).accent).toBe('orange')
    // A font is a family's name only: nothing that could end the CSS string.
    expect(checkPrefs({ fontUi: ' JetBrains Mono ', fontMono: 'x"; color: red' })).toMatchObject({
      fontUi: 'JetBrains Mono',
      fontMono: 'x color: red',
    })
    expect(checkPrefs({ fontUi: 3 }).fontUi).toBe('')
    expect(checkPrefs({ codeTheme: 'one-dark-pro' }).codeTheme).toBe('one-dark-pro')
    expect(checkPrefs({ codeTheme: 'solarized-light' }).codeTheme).toBe('github-dark')
    expect(checkPrefs({ deleteToTrash: false, confirmPermanentDelete: 'no' })).toMatchObject({ deleteToTrash: false, confirmPermanentDelete: true })
    expect(checkPrefs({ previewTabs: false }).previewTabs).toBe(false)
    expect(checkPrefs({ previewTabs: 'no' }).previewTabs).toBe(true)
    expect(checkPrefs({ accentColors: { blue: '#1E90FF', pink: 'red', custom: '#123456', nope: '#000000' } }).accentColors).toEqual({
      blue: '#1e90ff',
      custom: '#123456',
    })
    expect(
      checkPrefs({ sound: false, volume: 150, sidebarSessions: 8, notify: { done: false, failed: 'no' }, extra: 1 }),
    ).toEqual({
      ...DEFAULT_PREFS,
      sound: false,
      sidebarSessions: 8,
      notify: { ...DEFAULT_PREFS.notify, done: false },
    })
  })

  it('keep valid hidden model keys in order, without repeats, and fall back as a whole setting', () => {
    expect(modelKey('mistral', 'codestral-2508')).toBe('mistral/codestral-2508')
    const base = { ...DEFAULT_PREFS, hiddenModels: ['base/model'] }
    expect(
      checkPrefs(
        {
          hiddenModels: [
            'mistral/codestral-2508',
            'openrouter/deepseek/chat',
            'mistral/codestral-2508',
            '',
            'missing-a-separator',
            42,
            null,
          ],
        },
        base,
      ).hiddenModels,
    ).toEqual(['mistral/codestral-2508', 'openrouter/deepseek/chat'])
    expect(checkPrefs({ hiddenModels: [] }, base).hiddenModels).toEqual([])
    expect(checkPrefs({ hiddenModels: 'mistral/codestral-2508' }, base).hiddenModels).toEqual(['base/model'])
    expect(checkPrefs({}, base).hiddenModels).toEqual(['base/model'])
    expect(checkPrefs({}, base).hiddenModels).not.toBe(base.hiddenModels)
  })

  it('take a divider color and width and a side panels color, else the defaults', () => {
    expect(checkPrefs({ dividerColor: '#3A3A3A', dividerWidth: 2, sideColor: '#0a0a0a' })).toMatchObject({
      dividerColor: '#3a3a3a',
      dividerWidth: 2,
      sideColor: '#0a0a0a',
    })
    expect(checkPrefs({ dividerColor: 'red', dividerWidth: 5, sideColor: '#fff' })).toMatchObject({
      dividerColor: DEFAULT_PREFS.dividerColor,
      dividerWidth: 3,
      sideColor: '#000000',
    })
  })

  it('take text sizes within bounds, and the old sidebar size as the sidebar text size', () => {
    expect(checkPrefs({ textSizes: { chat: 19, code: 40, trail: 'big' } }).textSizes).toEqual({
      ...DEFAULT_PREFS.textSizes,
      chat: 19,
    })
    expect(checkPrefs({ textSizes: { file: 15 } }).textSizes.terminal).toBe(15)
    expect(checkPrefs({ textSizes: { file: 15, terminal: 20 } }).textSizes.terminal).toBe(20)
    expect(checkPrefs({ sidebarSize: 'large' }).textSizes.sidebar).toBe(18)
    expect(checkPrefs({ sidebarSize: 'compact', textSizes: { sidebar: 15 } }).textSizes.sidebar).toBe(15)
    expect(checkPrefs({ sidebarSize: 'normal' })).not.toHaveProperty('sidebarSize')
  })

  it('are saved on each change and read back; a broken file is the defaults', async () => {
    const path = file()
    const store = new PrefsStore(path)
    expect(await store.load()).toEqual(DEFAULT_PREFS)
    await store.set({ volume: 30, notify: { approval: false }, sounds: { done: 'soft' } })
    expect(store.get().sounds).toEqual({ ...DEFAULT_PREFS.sounds, done: 'soft' })
    await store.set({ textSizes: { chat: 18 } })
    await store.set({ textSizes: { code: 15 } })
    expect(store.get().textSizes).toEqual({ ...DEFAULT_PREFS.textSizes, chat: 18, code: 15 })
    await store.set({ accentColors: { blue: '#000080', custom: '#ff00ff' } })
    await store.set({ accentColors: { blue: null } })
    expect(store.get().accentColors).toEqual({ custom: '#ff00ff' })
    expect(await new PrefsStore(path).load()).toMatchObject({ volume: 30, notify: { approval: false, done: true } })
    expect(JSON.parse(readFileSync(path, 'utf8')).volume).toBe(30)
    await expect(store.set('loud')).rejects.toThrow('bad settings')

    writeFileSync(path, '{ not json')
    expect(await new PrefsStore(path).load()).toEqual(DEFAULT_PREFS)
  })
})

describe('roleHex', () => {
  it('colors every role: its own, moka palette names, the built-ins as the user has them, the rest by name', async () => {
    const { roleHex } = await import('../src/shared')
    expect(roleHex('mine', '#AABBCC')).toBe('#aabbcc')
    expect(roleHex('agent', 'WARNING')).toBe('#ffaf24')
    expect(roleHex('chat', 'SUCCESS')).toBe('#57ff81')
    expect(roleHex('agent')).toBe('#ffaf24')
    expect(roleHex('chat', '')).toBe('#57ff81')
    // Any other: an accent, the same each time.
    expect(roleHex('careful')).toMatch(/^#[0-9a-f]{6}$/)
    expect(['#ffaf24', '#57ff81']).not.toContain(roleHex('careful'))
    expect(roleHex('careful')).toBe(roleHex('careful'))
  })
})
