/** `@path` mentions: finding, tokenizing, ranking files, and inserting. */
import { describe, expect, it } from 'vitest'
import { dropMention, hasMention, insertMention, mentionAt, mentionSegments, rank } from '../src/renderer/src/mentions'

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

  it('splits into plain text and complete mention spans, without trailing punctuation', () => {
    const text = 'read @src/main.ts, then @docs/.'
    expect(mentionSegments(text)).toEqual([
      { text: 'read ' },
      { text: '@src/main.ts', mention: true },
      { text: ', then ' },
      { text: '@docs/', mention: true },
      { text: '.' },
    ])
    expect(mentionSegments(text).map((part) => part.text).join('')).toBe(text)
    expect(mentionSegments('')).toEqual([])
  })

  it('tokenizes quoted paths and escaped spaces, but not email addresses', () => {
    expect(mentionSegments("open @'my notes.md' and @\"other file.ts\" now")).toEqual([
      { text: 'open ' },
      { text: "@'my notes.md'", mention: true },
      { text: ' and ' },
      { text: '@"other file.ts"', mention: true },
      { text: ' now' },
    ])
    expect(mentionSegments(String.raw`open @my\ file.md now`)).toEqual([
      { text: 'open ' },
      { text: String.raw`@my\ file.md`, mention: true },
      { text: ' now' },
    ])
    expect(mentionSegments('mail me@home.com')).toEqual([{ text: 'mail me@home.com' }])
    expect(hasMention('mail me@home.com')).toBe(false)
    expect(hasMention('mail me@home.com or @home')).toBe(true)
    expect(hasMention('plain text')).toBe(false)
  })

  it('rank file names that start with the query first, then close matches', () => {
    const paths = ['src/', 'src/main.ts', 'src/core/session.ts', 'test/main.test.ts', 'README.md', 'docs/', 'scripts/make.sh']
    expect(rank(paths, 'main')).toEqual(['src/main.ts', 'test/main.test.ts'])
    expect(rank(paths, 'ses')[0]).toBe('src/core/session.ts')
    expect(rank(paths, 'srcmain')[0]).toBe('src/main.ts')
    expect(rank(paths, 'zzz')).toEqual([])
    expect(rank(paths, '').slice(0, 4)).toEqual(['docs/', 'src/', 'README.md', 'scripts/make.sh'])
  })

  it('keeps an exact file match but hides the folder being drilled into', () => {
    expect(rank(['README.md', 'package.json', 'package-lock.json'], 'package.json')[0]).toBe('package.json')
    expect(rank(['src/', 'src/a.ts'], 'src/')).toEqual(['src/a.ts'])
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
