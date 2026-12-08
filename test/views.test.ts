import { describe, expect, it } from 'vitest'
import { addedDiff, fileShape, languageOf, projectRelative, sessionEdits, sizeText } from '../src/renderer/src/views'

describe('views', () => {
  it('finds the files a session changed, relative to its project', () => {
    const tool = (id: string, name: string, args: object, outcome = 'completed', diff = '') => ({ kind: 'tool', id, name, args: JSON.stringify(args), outcome, diff })
    const items = [
      { kind: 'user' },
      {
        kind: 'assistant',
        parts: [
          tool('a', 'edit', { path: 'src/a.ts' }, 'completed', '--- a\n+++ b\n'),
          tool('b', 'read', { path: 'src/a.ts' }),
          tool('c', 'write', { path: '/p/src/a.ts', content: 'x\n' }),
          tool('d', 'edit', { path: 'gone.ts' }, 'failed'),
          tool('e', 'write', { path: '/elsewhere/x', content: '' }),
          tool('f', 'write', { path: './b.md', content: 'y' }),
        ],
      },
    ]
    const edits = sessionEdits(items, '/p/')
    expect([...edits.keys()]).toEqual(['src/a.ts', 'b.md'])
    expect(edits.get('src/a.ts')).toEqual([
      { call: 'a', name: 'edit', diff: '--- a\n+++ b\n' },
      { call: 'c', name: 'write', diff: '', content: 'x\n' },
    ])
  })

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
