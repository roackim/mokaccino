/**
 * Code highlighting with Shiki. Colors are set on the elements one by one
 * (CSSOM), never as `style` attributes: the CSP allows no inline style.
 * Shiki's JavaScript engine, not its WebAssembly one: no `wasm-unsafe-eval`.
 */
import { createSignal } from 'solid-js'
import { createHighlighterCore, type HighlighterCore, type ThemedToken } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import { bundledLanguages, bundledLanguagesAlias } from 'shiki/langs'
import { bundledThemes } from 'shiki/themes'
import { DEFAULT_PREFS, type CodeTheme } from '../../shared'

/** The theme of the settings; reading it in an effect repaints on a change. */
const [theme, setTheme] = createSignal<CodeTheme>(DEFAULT_PREFS.codeTheme)
export { theme as codeTheme, setTheme as setCodeTheme }

let highlighter: HighlighterCore | undefined
let loading: Promise<HighlighterCore> | undefined
const languages = new Map<string, Promise<void>>()
const themes = new Map<CodeTheme, Promise<void>>()

function load(): Promise<HighlighterCore> {
  loading ??= createHighlighterCore({
    themes: [],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  })
    .then((created) => (highlighter = created))
    .catch((error: unknown) => {
      loading = undefined
      throw error
    })
  return loading
}

/** Starts loading `name`; resolves when it is there. */
function prepareTheme(name: CodeTheme): Promise<void> {
  let ready = themes.get(name)
  if (!ready) {
    const importer = Object.hasOwn(bundledThemes, name) ? bundledThemes[name] : undefined
    ready = (importer
      ? load().then(async (loaded) => {
          await loaded.loadTheme(importer())
        })
      : Promise.reject(new Error(`Unknown code theme: ${name}`))
    ).catch((error: unknown) => {
      themes.delete(name)
      throw error
    })
    themes.set(name, ready)
  }
  return ready
}

/** The language's name in Shiki, or undefined when Shiki has none. */
function known(lang: string): string | undefined {
  const name = lang.toLowerCase()
  if (Object.hasOwn(bundledLanguages, name)) return name
  if (Object.hasOwn(bundledLanguagesAlias, name)) return name
  return undefined
}

/** Starts loading what `lang` needs; resolves when it is there. */
function prepare(lang: string): Promise<void> {
  let ready = languages.get(lang)
  if (!ready) {
    const importer = Object.hasOwn(bundledLanguages, lang)
      ? (bundledLanguages as Record<string, () => Promise<unknown>>)[lang]
      : Object.hasOwn(bundledLanguagesAlias, lang)
        ? (bundledLanguagesAlias as Record<string, () => Promise<unknown>>)[lang]
        : undefined
    ready = (importer
      ? load().then(async (loaded) => {
          const module = (await importer()) as { default: Parameters<HighlighterCore['loadLanguage']>[0] }
          await loaded.loadLanguage(module.default)
        })
      : Promise.reject(new Error(`Unknown language: ${lang}`))
    ).catch((error: unknown) => {
      languages.delete(lang)
      throw error
    })
    languages.set(lang, ready)
  }
  return ready
}

/**
 * Highlights every `pre > code.language-*` under `root`. Synchronous once
 * the language is loaded (a streamed block does not flicker); the first
 * time, the block is highlighted when its language arrives.
 */
export function highlightIn(root: HTMLElement): void {
  for (const code of root.querySelectorAll<HTMLElement>('pre > code[class*="language-"]')) {
    const lang = known(/language-([\w+#.-]+)/.exec(code.className)?.[1] ?? '')
    if (!lang) continue
    const text = code.textContent ?? ''
    const name = theme()
    if (
      highlighter?.getLoadedLanguages().includes(highlighter.resolveLangAlias(lang)) &&
      highlighter.getLoadedThemes().includes(name)
    ) {
      try {
        paint(code, highlighter.codeToTokens(text, { lang, theme: name }).tokens)
        delete code.dataset['hlRetry']
      } catch {
        continue
      }
    } else {
      void Promise.all([prepare(lang), prepareTheme(name)])
        .then(() => {
          if (code.isConnected && code.textContent === text && code.dataset['hlRetry'] !== '1') {
            code.dataset['hlRetry'] = '1'
            highlightIn(code.parentElement!)
          }
        })
        .catch(() => undefined)
    }
  }
}

function paint(code: HTMLElement, lines: ThemedToken[][]): void {
  const fragment = document.createDocumentFragment()
  lines.forEach((tokens, index) => {
    if (index > 0) fragment.append('\n')
    for (const token of tokens) {
      const span = document.createElement('span')
      span.textContent = token.content
      if (token.color) span.style.color = token.color
      if (token.fontStyle && token.fontStyle & 1) span.style.fontStyle = 'italic'
      if (token.fontStyle && token.fontStyle & 2) span.style.fontWeight = '600'
      fragment.append(span)
    }
  })
  code.replaceChildren(fragment)
}
