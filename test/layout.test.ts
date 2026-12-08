import { describe, expect, it } from 'vitest'
import { closeTab, closeWhere, emptyLayout, findTab, moveTab, openBeside, openChats, openTab, readLayout, resizeGroups, showTab, tabKey, type Layout } from '../src/renderer/src/layout'

const chat = (id: string) => ({ kind: 'chat' as const, id })
const file = (path: string) => ({ kind: 'file' as const, path })
const keys = (layout: Layout) => layout.groups.map((group) => group.tabs.map(tabKey))

describe('the project layout', () => {
  it('opens a tab after the shown one, or shows it where it is', () => {
    let layout = openTab(emptyLayout(), chat('a'))
    layout = openTab(layout, file('x.ts'))
    layout = showTab(layout, 'chat:a')
    layout = openTab(layout, file('y.ts'))
    expect(keys(layout)).toEqual([['chat:a', 'file:y.ts', 'file:x.ts']])
    const again = openTab(layout, file('x.ts'))
    expect(keys(again)).toEqual(keys(layout))
    expect(again.groups[0]!.active).toBe('file:x.ts')
  })

  it('splits by moving a tab to a side, and joins back when a group empties', () => {
    let layout = openTab(openTab(emptyLayout(), chat('a')), file('x.ts'))
    layout = moveTab(layout, 'file:x.ts', 0, 'right')
    expect(keys(layout)).toEqual([['chat:a'], ['file:x.ts']])
    expect(layout.focused).toBe(1)
    expect(layout.groups.map((group) => group.size)).toEqual([0.5, 0.5])
    // What opens goes to the focused group.
    layout = openTab(layout, file('y.ts'))
    expect(keys(layout)).toEqual([['chat:a'], ['file:x.ts', 'file:y.ts']])
    // Moving the last tabs of a group away removes it, its width to its heir.
    layout = moveTab(layout, 'file:x.ts', 0, 'center')
    layout = moveTab(layout, 'file:y.ts', 0, 'left')
    expect(keys(layout)).toEqual([['file:y.ts'], ['chat:a', 'file:x.ts']])
    expect(layout.groups.reduce((sum, group) => sum + group.size, 0)).toBe(1)
  })

  it('closes a tab, showing its neighbor, never removing the last group', () => {
    let layout = openTab(openTab(openTab(emptyLayout(), chat('a')), file('x')), file('y'))
    layout = showTab(layout, 'file:x')
    layout = closeTab(layout, 'file:x')
    expect(layout.groups[0]!.active).toBe('file:y')
    layout = closeWhere(layout, () => true)
    expect(layout.groups).toHaveLength(1)
    expect(layout.groups[0]!.tabs).toEqual([])
  })

  it('keeps the focus on its group when another one goes', () => {
    let layout = openTab(openTab(emptyLayout(), chat('a')), chat('b'))
    layout = moveTab(layout, 'chat:b', 0, 'right')
    layout = openTab(layout, file('z'))
    layout = closeTab(layout, 'chat:a')
    expect(keys(layout)).toEqual([['chat:b', 'file:z']])
    expect(layout.focused).toBe(0)
    expect(findTab(layout, 'file:z')).toEqual({ group: 0, index: 1 })
    expect(openChats(layout)).toEqual(['b'])
  })

  it('resizes between two groups, within bounds', () => {
    let layout = moveTab(openTab(openTab(emptyLayout(), chat('a')), file('x')), 'file:x', 0, 'right')
    layout = resizeGroups(layout, 0, 0.2)
    expect(layout.groups.map((group) => group.size)).toEqual([0.7, 0.30000000000000004])
    layout = resizeGroups(layout, 0, 5)
    expect(layout.groups[0]!.size).toBeCloseTo(0.85)
  })

  it('reads back what it stored, dropping what is malformed', () => {
    expect(readLayout({ groups: [{ tabs: [chat('a'), { kind: 'nope' }], active: 'chat:a', size: 2 }, { tabs: [] }], focused: 5 })).toEqual({
      groups: [{ tabs: [chat('a')], active: 'chat:a', size: 2 }],
      focused: 0,
    })
    expect(readLayout('x')).toBeUndefined()
  })

  it('opens a file beside a chat, keeping the chat in sight', () => {
    let layout = openBeside(openTab(emptyLayout(), chat('a')), file('x'))
    expect(keys(layout)).toEqual([['chat:a'], ['file:x']])
    expect(layout.focused).toBe(1)
    // The focused group shows a file: the next one goes there.
    layout = openBeside(layout, file('y'))
    expect(keys(layout)).toEqual([['chat:a'], ['file:x', 'file:y']])
    // From the chat again: into the group beside it, not a new one.
    layout = openBeside({ ...layout, focused: 0 }, file('z'))
    expect(keys(layout)).toEqual([['chat:a'], ['file:x', 'file:y', 'file:z']])
  })
})
