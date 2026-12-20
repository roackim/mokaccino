import { describe, expect, it } from 'vitest'
import { addedDiff, diffRows, diffStats, fileShape, languageOf, projectRelative, sizeText } from '../src/renderer/src/views'

describe('views', () => {
  it('takes paths into the project or leaves them out', () => {
    expect(projectRelative('/p/a/b', '/p')).toBe('a/b')
    expect(projectRelative('/pa/b', '/p')).toBeUndefined()
    expect(projectRelative('./a', '/p')).toBe('a')
    expect(projectRelative('../a', '/p')).toBeUndefined()
  })

  it('draws a new file as added lines', () => {
    expect(addedDiff('a.txt', 'one\ntwo\n')).toBe('--- /dev/null\n+++ b/a.txt\n@@ -0,0 +1,2 @@\n+one\n+two\n')
  })

  it('knows a file by its name', () => {
    expect(fileShape('a/b.PNG')).toBe('image')
    expect(fileShape('README.md')).toBe('markdown')
    expect(fileShape('x.pdf')).toBe('pdf')
    expect(fileShape('Makefile')).toBe('text')
    expect(languageOf('Containerfile')).toBe('dockerfile')
    expect(languageOf('box.Containerfile')).toBe('dockerfile')
    expect(languageOf('src/a.ts')).toBe('ts')
    expect(languageOf('LICENSE')).toBe('text')
    expect(sizeText(512)).toBe('512 B')
    expect(sizeText(1536)).toBe('1.5 KB')
    expect(sizeText(20 * 1024 * 1024)).toBe('20 MB')
  })
})

describe('diffRows', () => {
  it('numbers kept, added and removed lines, with a gap between hunks', () => {
    const diff = [
      'diff --git a/x b/x', '--- a/x', '+++ b/x',
      '@@ -1,2 +1,2 @@', ' a', '-b', '+B',
      '@@ -10 +10,2 @@', ' j', '+k', '\\ No newline at end of file', '',
    ].join('\n')
    expect(diffRows(diff)).toEqual([
      { kind: 'same', old: 1, new: 1, text: 'a' },
      { kind: 'del', old: 2, text: 'b' },
      { kind: 'add', new: 2, text: 'B' },
      { kind: 'gap', text: '' },
      { kind: 'same', old: 10, new: 10, text: 'j' },
      { kind: 'add', new: 11, text: 'k' },
    ])
    expect(diffStats(diff)).toEqual({ added: 2, removed: 1 })
  })

  it('ignores file headers and counts only hunk additions and removals', () => {
    expect(diffStats('')).toEqual({ added: 0, removed: 0 })
    expect(diffStats(addedDiff('new.ts', 'a\nb\nc\n'))).toEqual({ added: 3, removed: 0 })
  })
})
