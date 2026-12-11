import { describe, expect, it } from 'vitest'
import { settledEnd } from '../src/renderer/src/streaming'

describe('a streaming reply, cut where its done blocks end', () => {
  it('cuts after the last blank line a new block follows', () => {
    expect(settledEnd('one')).toBe(0)
    expect(settledEnd('one\n\ntwo')).toBe(5)
    expect(settledEnd('one\n\ntwo\n\nthr')).toBe(10)
    // The blank line came, the next block not yet: no cut there.
    expect(settledEnd('one\n\ntwo\n\n')).toBe(5)
    // An indented line goes on the block before (a list item's paragraph, indented code).
    expect(settledEnd('- a\n\n  more')).toBe(0)
  })

  it('never cuts inside a code block, open or closed', () => {
    const open = 'intro\n\n```ts\nconst a = 1\n\nconst b = 2'
    expect(settledEnd(open)).toBe(7)
    const closed = 'intro\n\n```ts\nconst a = 1\n\nconst b = 2\n```\n\nafter'
    expect(settledEnd(closed)).toBe(closed.indexOf('after'))
    // A shorter fence or another character does not close it.
    expect(settledEnd('````\n```\n\nstill code')).toBe(0)
    expect(settledEnd('~~~\n```\n\nstill code')).toBe(0)
  })
})
