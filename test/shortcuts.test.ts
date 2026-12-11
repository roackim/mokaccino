import { describe, expect, it, vi } from 'vitest'
import { pressed, runShortcuts, type KeyPress } from '../src/renderer/src/shortcuts'

const key = (key: string, more: Partial<KeyPress> = {}) =>
  ({ key, code: '', ctrlKey: true, shiftKey: false, preventDefault: vi.fn(), ...more })

describe('a shortcut', () => {
  it('is its keys: Ctrl, Shift as written, a letter either case', () => {
    expect(pressed(key('b'), 'Ctrl+B')).toBe(true)
    expect(pressed(key('B', { shiftKey: true }), 'Ctrl+B')).toBe(false)
    expect(pressed(key('O', { shiftKey: true }), 'Ctrl+Shift+O')).toBe(true)
    expect(pressed(key('b', { ctrlKey: false }), 'Ctrl+B')).toBe(false)
  })

  it('lets Shift be either with Any, and reads a key by its place in brackets', () => {
    expect(pressed(key('Tab', { shiftKey: true }), 'Ctrl+Any+Tab')).toBe(true)
    expect(pressed(key('Tab'), 'Ctrl+Any+Tab')).toBe(true)
    // Ctrl+* on a French keyboard: where \ is on a US one.
    expect(pressed(key('*', { code: 'Backslash' }), 'Ctrl+Any+[Backslash]')).toBe(true)
  })

  it('runs the first that matches, its default prevented unless it says it did not take the key', () => {
    const first = key('e')
    const ran: string[] = []
    expect(runShortcuts(first, [{ keys: 'Ctrl+E', run: () => void ran.push('e') }, { keys: 'Ctrl+E', run: () => void ran.push('again') }])).toBe(true)
    expect(ran).toEqual(['e'])
    expect(first.preventDefault).toHaveBeenCalled()
    const second = key('1')
    expect(runShortcuts(second, [{ keys: 'Ctrl+Any+1', run: () => false }])).toBe(false)
    expect(second.preventDefault).not.toHaveBeenCalled()
  })
})
