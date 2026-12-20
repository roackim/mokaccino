import { describe, expect, it, vi } from 'vitest'
import { pressed, runShortcuts, type KeyPress, type Shortcut } from '../src/renderer/src/shortcuts'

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

  it('does not let AltGr or Meta turn Ctrl shortcuts into AltGr typing', () => {
    expect(pressed(key('0', { altKey: true }), 'Ctrl+0')).toBe(false)
    expect(pressed(key('1', { altKey: true }), 'Ctrl+Any+1')).toBe(false)
    expect(pressed(key('0', { metaKey: true }), 'Ctrl+0')).toBe(false)
    expect(pressed(key('1', { metaKey: true }), 'Ctrl+Any+1')).toBe(false)
    expect(pressed(key('0', { altKey: true }), 'Ctrl+Alt+0')).toBe(true)
    expect(pressed(key('0', { metaKey: true }), 'Ctrl+Meta+0')).toBe(true)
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

  it('tries later matches after one declines, unless the event was already handled', () => {
    const event = key('1')
    const ran: string[] = []
    const table: Shortcut[] = [
      { keys: 'Ctrl+Any+1', run: () => false },
      { keys: 'Ctrl+1', run: () => void ran.push('second') },
    ]
    expect(runShortcuts(event, table)).toBe(true)
    expect(ran).toEqual(['second'])
    const prevented = key('1', { defaultPrevented: true })
    expect(runShortcuts(prevented, table)).toBe(false)
    expect(ran).toEqual(['second'])
  })
})
