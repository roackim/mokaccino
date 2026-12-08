/** `@path` mentions: finding the one being typed, ranking files, inserting, stripping on send. */
import { describe, expect, it } from 'vitest'
import { dropMention, insertMention, mentionAt, rank, unmention } from '../src/renderer/src/mentions'

describe('mentions', () => {
  it('are found at the cursor, after a space or at the start', () => {
    expect(mentionAt('@', 1)).toEqual({ start: 0, query: '' })
    expect(mentionAt('look at @src/ma', 15)).toEqual({ start: 8, query: 'src/ma' })
    expect(mentionAt('mail me@home', 12)).toBeNull()
    expect(mentionAt('@src done', 9)).toBeNull()
    expect(mentionAt("@'my fi", 7)).toBeNull()
  })

  it('go in as @path; a file gets a space, a folder does not', () => {
    expect(insertMention('see @ma', 4, 7, 'src/main.ts')).toEqual({ text: 'see @src/main.ts ', cursor: 17 })
    expect(insertMention('see @sr', 4, 7, 'src/')).toEqual({ text: 'see @src/', cursor: 9 })
    expect(insertMention('@ma please', 0, 3, 'main.ts')).toEqual({ text: '@main.ts please', cursor: 9 })
    expect(insertMention('@my', 0, 3, 'my notes.md')).toEqual({ text: "@'my notes.md' ", cursor: 15 })
  })

  it('become plain paths on send, as moka does', () => {
    expect(unmention('read @src/main.ts, then @docs/.')).toBe('read src/main.ts, then docs/.')
    expect(unmention("open @'my notes.md' now")).toBe("open 'my notes.md' now")
    expect(unmention('mail me@home.com')).toBe('mail me@home.com')
  })

  it('rank file names that start with the query first, then close matches', () => {
    const paths = ['src/', 'src/main.ts', 'src/core/session.ts', 'test/main.test.ts', 'README.md', 'docs/', 'scripts/make.sh']
    expect(rank(paths, 'main')).toEqual(['src/main.ts', 'test/main.test.ts'])
    expect(rank(paths, 'ses')[0]).toBe('src/core/session.ts')
    expect(rank(paths, 'srcmain')[0]).toBe('src/main.ts')
    expect(rank(paths, 'zzz')).toEqual([])
    expect(rank(paths, '').slice(0, 4)).toEqual(['docs/', 'src/', 'README.md', 'scripts/make.sh'])
  })
})

describe('a file dropped into the message', () => {
  it('is mentioned where the cursor is, spaced from what is around it', () => {
    expect(dropMention('', 0, 'src/a.ts')).toEqual({ text: '@src/a.ts ', cursor: 10 })
    expect(dropMention('look at', 7, 'a.ts')).toEqual({ text: 'look at @a.ts ', cursor: 14 })
    expect(dropMention('see  now', 4, 'a.ts')).toEqual({ text: 'see @a.ts now', cursor: 9 })
    expect(dropMention('x', 1, 'src/')).toEqual({ text: 'x @src/', cursor: 7 })
    expect(dropMention('', 0, 'my file.md')).toEqual({ text: "@'my file.md' ", cursor: 14 })
  })
})
