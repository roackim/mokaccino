import { readFileSync } from 'node:fs'
import MarkdownIt from 'markdown-it'
import ts from 'typescript'
import { beforeEach, describe, expect, it, vi } from 'vitest'

interface PurifyOptions {
  ALLOWED_TAGS?: string[]
  ALLOWED_ATTR?: string[]
  ALLOW_DATA_ATTR?: boolean
  ALLOWED_URI_REGEXP?: RegExp
}

// Node has no DOM for DOMPurify: execute the real module with its DOM boundary mocked.
const sanitize = vi.fn((html: string, options?: PurifyOptions) => {
  void options
  return html
})
const source = readFileSync(new URL('../src/renderer/src/markdown.ts', import.meta.url), 'utf8')
const javascript = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2024, esModuleInterop: true },
}).outputText
const markdownModule = { exports: {} as { renderMarkdown: (text: string) => string } }
const localRequire = (id: string): unknown => {
  if (id === 'dompurify') return { __esModule: true, default: { sanitize } }
  if (id === 'markdown-it') return MarkdownIt
  throw new Error(`Unexpected import: ${id}`)
}
new Function('exports', 'require', 'module', javascript)(markdownModule.exports, localRequire, markdownModule)
const { renderMarkdown } = markdownModule.exports

beforeEach(() => sanitize.mockClear())

describe('markdown rendering', () => {
  it('renders headings, lists, tables, links, and code through the sanitizer', () => {
    const html = renderMarkdown(
      [
        '# Heading',
        '',
        '- one',
        '- two',
        '',
        '| A | B |',
        '| --- | --- |',
        '| 1 | 2 |',
        '',
        '[site](https://example.com) and `inline`',
        '',
        '```ts',
        'const answer = 42',
        '```',
      ].join('\n'),
    )
    expect(html).toContain('<h1>Heading</h1>')
    expect(html).toContain('<ul>')
    expect(html).toContain('<table>')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('<code>inline</code>')
    expect(html).toContain('<pre><code class="language-ts">')
    expect(sanitize).toHaveBeenCalledOnce()
  })

  it('uses an explicit tag, attribute, and HTTP(S)-only URI allowlist', () => {
    renderMarkdown('text')
    const options = sanitize.mock.calls[0]?.[1]
    expect(options?.ALLOWED_TAGS).toEqual([
      'p',
      'br',
      'strong',
      'em',
      'del',
      's',
      'code',
      'pre',
      'blockquote',
      'ul',
      'ol',
      'li',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'hr',
      'a',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'span',
      'div',
      'sup',
      'sub',
    ])
    expect(options?.ALLOWED_ATTR).toEqual(['href', 'title', 'class', 'start'])
    expect(options?.ALLOW_DATA_ATTR).toBe(false)
    const uris = options?.ALLOWED_URI_REGEXP
    expect(uris?.test('https://example.com')).toBe(true)
    expect(uris?.test('http://example.com')).toBe(true)
    expect(uris?.test('mailto:a@example.com')).toBe(false)
    expect(uris?.test('tel:+123')).toBe(false)
    expect(uris?.test('#fragment')).toBe(false)
    expect(uris?.test('/relative')).toBe(false)
  })
})
