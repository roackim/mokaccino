import { describe, expect, it } from 'vitest'
import { addedDiff, fileShape, languageOf, projectRelative, sizeText } from '../src/renderer/src/views'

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
