/**
 * A text in CodeMirror, bound to a value (a sandbox's file, its build
 * file): what is typed goes out through `onChange`; a value changed from
 * elsewhere (the form, the agent writing the file) comes in, unless it is
 * what was just typed. The look and the language as in a file's tab.
 */
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, indentOnInput, LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState } from '@codemirror/state'
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers } from '@codemirror/view'
import { createEffect, onCleanup, onMount } from 'solid-js'
import { frameLook, syntaxLook } from '../editor-look'
import { codeTheme } from '../highlight'

export function TextEditor(props: {
  value: string
  /** Its language is the one of this file name (`godot.Containerfile`, `box.toml`). */
  filename: string
  onChange?: (text: string) => void
  readOnly?: boolean
  label: string
}) {
  let pane!: HTMLDivElement
  let view: EditorView | undefined
  const look = new Compartment()
  const language = new Compartment()
  /** The text last sent out: coming back as the value, it is not put in again (the cursor stays). */
  let sent: string | undefined
  /** A value from elsewhere being put in: not sent back out. */
  let applying = false
  onMount(() => {
    // In a shadow root, as a file's editor: CodeMirror's styles are then allowed by the CSP.
    const shadow = pane.attachShadow({ mode: 'open' })
    view = new EditorView({
      root: shadow,
      parent: shadow,
      state: EditorState.create({
        doc: props.value,
        extensions: [
          lineNumbers(),
          highlightActiveLineGutter(),
          history(),
          drawSelection(),
          indentOnInput(),
          bracketMatching(),
          closeBrackets(),
          highlightActiveLine(),
          highlightSelectionMatches(),
          search({ top: true }),
          keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
          EditorState.readOnly.of(!!props.readOnly),
          EditorView.contentAttributes.of({ 'aria-label': props.label }),
          frameLook,
          look.of([]),
          language.of([]),
          // eslint-disable-next-line solid/reactivity -- CodeMirror's listener, an event handler
          EditorView.updateListener.of((update) => {
            if (!update.docChanged || applying) return
            sent = update.state.doc.toString()
            props.onChange?.(sent)
          }),
        ],
      }),
    })
    const found = LanguageDescription.matchFilename(languages, props.filename)
    if (found) void found.load().then((support) => view?.dispatch({ effects: language.reconfigure(support) }))
  })
  // A value from elsewhere: the text replaced, unless it is what was typed.
  createEffect(() => {
    const value = props.value
    if (!view || value === sent || value === view.state.doc.toString()) return
    sent = undefined
    applying = true
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } })
    applying = false
  })
  createEffect(() => {
    const name = codeTheme()
    void syntaxLook(name).then((extension) => codeTheme() === name && view?.dispatch({ effects: look.reconfigure(extension) }))
  })
  onCleanup(() => view?.destroy())
  return <div ref={pane} class="h-full min-h-0 overflow-hidden" />
}
