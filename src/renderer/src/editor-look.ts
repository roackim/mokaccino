/**
 * The editor's look (CodeMirror): the window's colors and fonts, and its
 * syntax colors taken from the code theme of the settings (a Shiki theme,
 * as code blocks use): each Lezer tag gets the color the theme gives the
 * TextMate scope that means the same.
 */
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import type { Extension } from '@codemirror/state'
import { tags as t, type Tag } from '@lezer/highlight'
import { bundledThemes } from 'shiki/themes'
import type { CodeTheme } from '../../core/events'

/** Each Lezer tag, and the TextMate scopes that mean it, most specific first. */
const SCOPES: [Tag | Tag[], string[]][] = [
  [t.comment, ['comment']],
  [[t.controlKeyword, t.moduleKeyword], ['keyword.control', 'keyword']],
  [[t.keyword, t.operatorKeyword], ['keyword']],
  [t.definitionKeyword, ['storage.type', 'keyword']],
  [t.modifier, ['storage.modifier', 'keyword']],
  [[t.string, t.special(t.string), t.docString], ['string']],
  [t.regexp, ['string.regexp', 'string']],
  [t.escape, ['constant.character.escape', 'constant']],
  [t.number, ['constant.numeric', 'constant']],
  [[t.bool, t.null, t.atom], ['constant.language', 'constant']],
  [t.self, ['variable.language', 'variable']],
  [t.constant(t.variableName), ['variable.other.constant', 'constant']],
  [[t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName))], ['entity.name.function', 'support.function']],
  [[t.typeName, t.className], ['entity.name.type', 'support.type', 'entity.name']],
  [t.namespace, ['entity.name.namespace', 'entity.name.type']],
  [t.definition(t.typeName), ['entity.name.type']],
  [t.propertyName, ['variable.other.property', 'meta.object-literal.key', 'support.type.property-name']],
  [t.attributeName, ['entity.other.attribute-name']],
  [t.tagName, ['entity.name.tag']],
  [t.labelName, ['entity.name.label']],
  [[t.variableName, t.definition(t.variableName)], ['variable']],
  [t.operator, ['keyword.operator']],
  [t.meta, ['meta.preprocessor', 'meta']],
  [t.heading, ['markup.heading', 'entity.name.section']],
  [t.link, ['markup.underline.link']],
  [t.url, ['markup.underline.link', 'string']],
  [t.quote, ['markup.quote']],
  [t.monospace, ['markup.inline.raw', 'markup.raw']],
  [t.inserted, ['markup.inserted']],
  [t.deleted, ['markup.deleted']],
  [t.changed, ['markup.changed']],
  [t.invalid, ['invalid']],
]

interface Rule {
  scope?: string | string[]
  settings?: { foreground?: string; fontStyle?: string }
}

/** The theme's color (and style) for `scope`: its rule with the longest selector that `scope` falls under. */
function ruleFor(rules: Rule[], scope: string): Rule['settings'] | undefined {
  let best: { length: number; settings: Rule['settings'] } | undefined
  for (const rule of rules) {
    const selectors = Array.isArray(rule.scope) ? rule.scope : (rule.scope ?? '').split(',')
    for (const raw of selectors) {
      // A descendant selector ("markup.heading entity.name") is for its context only: left out.
      const selector = raw.trim()
      if (!selector || /\s/.test(selector) || !(scope === selector || scope.startsWith(`${selector}.`))) continue
      if (!best || selector.length >= best.length) best = { length: selector.length, settings: rule.settings }
    }
  }
  return best?.settings
}

const styles = new Map<CodeTheme, Promise<Extension>>()

/** The syntax colors of code theme `name`, once its theme is loaded. */
export function syntaxLook(name: CodeTheme): Promise<Extension> {
  let ready = styles.get(name)
  if (!ready) {
    ready = bundledThemes[name]().then(({ default: theme }) => {
      const rules = ((theme as { tokenColors?: Rule[] }).tokenColors ?? []) as Rule[]
      const specs = SCOPES.flatMap(([tag, scopes]) => {
        const settings = scopes.map((scope) => ruleFor(rules, scope)).find((found) => found?.foreground)
        if (!settings) return []
        const style = settings.fontStyle ?? ''
        return [
          {
            tag,
            color: settings.foreground,
            ...(style.includes('italic') && { fontStyle: 'italic' }),
            ...(style.includes('bold') && { fontWeight: '600' }),
          },
        ]
      })
      return [
        syntaxHighlighting(HighlightStyle.define([...specs, { tag: t.strong, fontWeight: '600' }, { tag: t.emphasis, fontStyle: 'italic' }])),
      ]
    })
    styles.set(name, ready)
  }
  return ready
}

/** The editor's frame: the file view's black, font, size and line height (CSS variables, so the settings apply live). */
export const frameLook = EditorView.theme(
  {
    '&': {
      height: '100%',
      backgroundColor: 'var(--color-bg)',
      color: 'var(--color-text)',
      fontSize: 'var(--text-code-view)',
    },
    '&.cm-focused': { outline: 'none' },
    '.cm-scroller': {
      fontFamily: 'var(--font-mono)',
      lineHeight: 'var(--code-line)',
    },
    '.cm-content': { padding: '12px 0', caretColor: 'var(--color-accent)' },
    '.cm-line': { padding: '0 16px 0 6px' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--color-accent)', borderLeftWidth: '2px' },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
      backgroundColor: 'color-mix(in srgb, var(--color-text) 22%, transparent)',
    },
    '.cm-activeLine': { backgroundColor: 'color-mix(in srgb, var(--color-text) 5%, transparent)' },
    '.cm-selectionMatch': { backgroundColor: 'color-mix(in srgb, var(--color-text) 12%, transparent)' },
    '&.cm-focused .cm-matchingBracket': {
      backgroundColor: 'transparent',
      outline: '1px solid color-mix(in srgb, var(--color-text) 45%, transparent)',
    },
    '.cm-gutters': {
      backgroundColor: 'var(--color-bg)',
      color: 'var(--color-muted)',
      border: 'none',
    },
    '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--color-text)' },
    // The numbers, then a narrow fold column whose arrows show only while the gutter is hovered (as VS Code).
    '.cm-lineNumbers .cm-gutterElement': { padding: '0 4px 0 12px' },
    '.cm-foldGutter .cm-gutterElement': { width: '12px', padding: '0', textAlign: 'center', cursor: 'pointer', opacity: '0', transition: 'opacity 0.15s' },
    '.cm-gutters:hover .cm-foldGutter .cm-gutterElement': { opacity: '1' },
    '.cm-foldPlaceholder': { backgroundColor: 'var(--color-raised)', border: 'none', color: 'var(--color-muted)' },
    '.cm-searchMatch': { backgroundColor: 'color-mix(in srgb, var(--color-attention) 25%, transparent)' },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'color-mix(in srgb, var(--color-attention) 50%, transparent)' },
    '.cm-panels': { backgroundColor: 'var(--color-panel)', color: 'var(--color-text)', fontFamily: 'var(--font-ui)' },
    '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--color-line)' },
    '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--color-line)' },
    '.cm-panel.cm-search': { padding: '6px 8px' },
    '.cm-panel.cm-search input, .cm-panel.cm-search button, .cm-panel.cm-search label': { fontSize: '13px' },
    '.cm-textfield': {
      backgroundColor: 'var(--color-bg)',
      border: '1px solid var(--color-edge)',
      borderRadius: '4px',
      color: 'var(--color-text)',
      padding: '2px 6px',
    },
    '.cm-button': {
      backgroundImage: 'none',
      backgroundColor: 'var(--color-raised)',
      border: '1px solid var(--color-edge)',
      borderRadius: '4px',
      color: 'var(--color-text)',
    },
    '.cm-tooltip': { backgroundColor: 'var(--color-panel)', border: '1px solid var(--color-edge)', color: 'var(--color-text)' },
  },
  { dark: true },
)
