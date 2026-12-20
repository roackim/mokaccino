import { describe, expect, it } from 'vitest'
import { StreamRevealer } from '../src/renderer/src/stream-revealer'

describe('StreamRevealer', () => {
  it('reveals graphemes gradually and proportional grains over the window', () => {
    const gradual = new StreamRevealer(20, 250)
    gradual.ingest('abcde', 0)
    expect(gradual.pending()).toBe(5)
    expect(gradual.tick(0)).toBe('a')
    expect(gradual.tick(49)).toBe('')
    expect(gradual.tick(50)).toBe('b')
    expect(gradual.tick(100)).toBe('c')
    expect(gradual.tick(150)).toBe('d')
    expect(gradual.tick(200)).toBe('e')
    expect(gradual.active()).toBe(false)
    expect(gradual.pending()).toBe(0)

    const grained = new StreamRevealer(20, 250)
    grained.ingest('abcdefghij', 0)
    expect(grained.tick(0)).toBe('ab')
    expect(grained.tick(50)).toBe('cd')
  })

  it('flushes whitespace-only input immediately and releases intervening whitespace for free', () => {
    const whitespace = new StreamRevealer()
    whitespace.ingest(' \n\t', 10)
    expect(whitespace.active()).toBe(true)
    expect(whitespace.pending()).toBe(0)
    expect(whitespace.tick(10)).toBe(' \n\t')
    expect(whitespace.active()).toBe(false)

    const spaced = new StreamRevealer(20, 250)
    spaced.ingest(' a\tb', 0)
    expect(spaced.tick(0)).toBe(' a')
    expect(spaced.tick(50)).toBe('\tb')
  })

  it('releases the whole buffer at the oldest character’s deadline', () => {
    const revealer = new StreamRevealer(20, 250)
    revealer.ingest('abcdef', 0)
    expect(revealer.tick(0)).toBe('ab')
    expect(revealer.tick(250)).toBe('cdef')
    expect(revealer.active()).toBe(false)

    const caughtUp = new StreamRevealer(20, 250)
    caughtUp.ingest('abcdef', 100)
    expect(caughtUp.tick(350)).toBe('abcdef')
  })

  it('does not move the oldest deadline when more text arrives', () => {
    const revealer = new StreamRevealer(20, 250)
    revealer.ingest('a', 0)
    revealer.ingest('b', 100)
    expect(revealer.tick(250)).toBe('ab')
    expect(revealer.active()).toBe(false)
  })

  it('never splits multi-codepoint grapheme clusters', () => {
    const family = '👨‍👩‍👧‍👦'
    const accented = 'e\u0301'
    const revealer = new StreamRevealer(20, 250)
    revealer.ingest(`A${family}${accented}B`, 0)
    expect(revealer.pending()).toBe(4)
    expect(revealer.tick(0)).toBe('A')
    expect(revealer.tick(50)).toBe(family)
    expect(revealer.tick(100)).toBe(accented)
    expect(revealer.tick(150)).toBe('B')
    expect(revealer.active()).toBe(false)
  })

  it('flushes remaining text; reset clears pending text and clock state', () => {
    const revealer = new StreamRevealer(20, 250)
    expect(revealer.flush()).toBe('')
    revealer.ingest('abc', 0)
    expect(revealer.tick(0)).toBe('a')
    expect(revealer.flush()).toBe('bc')
    expect(revealer.active()).toBe(false)
    expect(revealer.pending()).toBe(0)
    expect(revealer.flush()).toBe('')

    revealer.ingest('z', 1)
    expect(revealer.tick(1)).toBe('')
    revealer.reset()
    expect(revealer.active()).toBe(false)
    expect(revealer.pending()).toBe(0)
    expect(revealer.tick(1000)).toBe('')

    revealer.ingest('z', 1)
    expect(revealer.tick(1)).toBe('z')
    expect(revealer.active()).toBe(false)
  })
})
