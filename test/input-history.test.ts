import { describe, expect, it } from 'vitest'
import { InputHistory } from '../src/renderer/src/input-history'

describe('input history', () => {
  it('steps from the newest entry to the oldest, then stays at the oldest', () => {
    const history = new InputHistory(['first', 'second', 'third'])
    expect(history.browsing).toBe(false)
    expect(history.newer()).toBeUndefined()
    expect(history.older('draft')).toBe('third')
    expect(history.browsing).toBe(true)
    expect(history.older('third')).toBe('second')
    expect(history.older('second')).toBe('first')
    expect(history.older('first')).toBe('first')
  })

  it('steps forward and restores the stashed draft after the newest entry', () => {
    const history = new InputHistory(['first', 'second', 'third'])
    const draft = 'a draft\nwith another line'
    expect(history.older(draft)).toBe('third')
    expect(history.older('third')).toBe('second')
    expect(history.newer()).toBe('third')
    expect(history.newer()).toBe(draft)
    expect(history.browsing).toBe(false)
    expect(history.newer()).toBeUndefined()

    // A later navigation stashes the new draft, not the one already restored.
    expect(history.older('next draft')).toBe('third')
    expect(history.newer()).toBe('next draft')
  })

  it('reset leaves history mode and forgets the stashed draft', () => {
    const history = new InputHistory(['first', 'second'])
    expect(history.older('draft')).toBe('second')
    history.reset()
    expect(history.browsing).toBe(false)
    expect(history.newer()).toBeUndefined()
    expect(history.older('edited')).toBe('second')
    expect(history.newer()).toBe('edited')
  })

  it('skips empty entries and consecutive duplicates but keeps other repeated messages', () => {
    const history = new InputHistory(['', 'first', 'first', '  ', 'second', 'second', 'first'])
    expect(history.older('draft')).toBe('first')
    expect(history.older('first')).toBe('second')
    expect(history.older('second')).toBe('first')
    expect(history.older('first')).toBe('first')
  })

  it('handles no history and preserves multi-line entries exactly', () => {
    const empty = new InputHistory(['', '  '])
    expect(empty.older('draft')).toBeUndefined()
    expect(empty.browsing).toBe(false)
    expect(empty.newer()).toBeUndefined()

    const history = new InputHistory(['first\nsecond\nthird'])
    expect(history.older('draft')).toBe('first\nsecond\nthird')
    expect(history.newer()).toBe('draft')
  })
})
