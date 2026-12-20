/**
 * A file's editor (CodeMirror), in its tab. Each file's editor lives until
 * its tab closes (`disposeEditor`), so switching tabs keeps the text, the
 * undo history, the cursor and the scroll. Ctrl+S saves it (all or nothing),
 * refused when the file changed on disk since (the agent wrote it): then
 * the tab asks which to keep. FOUNDATIONAL_DECISIONS.md, "Editing files".
 */
import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { bracketMatching, foldGutter, foldKeymap, indentOnInput, LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { dockerfile, isDockerfile } from '../dockerfile'
import { highlightSelectionMatches, search, searchKeymap } from '@codemirror/search'
import { Compartment, EditorState, type Text } from '@codemirror/state'
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view'
import { createEffect, onCleanup, onMount, Show } from 'solid-js'
import { createStore } from 'solid-js/store'
import { CHANGED_ON_DISK, placeKey, type Place } from '../../../shared'
import { frameLook, syntaxLook } from '../editor-look'
import { codeTheme } from '../highlight'
import { errorText, notify } from '../notices'
import { api } from '../api'

/** Past this, a file is edited without its language (parsing it would hold the window up). */
const LANGUAGE_LIMIT = 2 * 1024 * 1024

interface Live {
  key: string
  view: EditorView
  saving?: Promise<boolean>
  /** What goes in the tab: the editor in a shadow root (see `make`). */
  host: HTMLDivElement
  place: Place
  path: string
  /** The SHA-256 of the bytes on disk the text was read from or last saved as. */
  base: string
  /** The text as on disk (`base`): unsaved while the editor's differs. */
  saved: Text
  /** The file began with a byte order mark: kept. */
  bom: boolean
  /** The next save overwrites whatever is on disk ("Keep mine"). */
  force: boolean
  look: Compartment
  language: Compartment
}

const live = new Map<string, Live>()

/** Per editor: its text differs from the file's. */
const [dirty, setDirty] = createStore<Record<string, boolean>>({})
/** Per editor with unsaved text: the file changed on disk meanwhile (its new bytes), to take or not. */
const [clash, setClash] = createStore<Record<string, { base: string; text: string } | undefined>>({})

/** The editor of `path` in a place (its `placeKey`: a project's `projectKey`, `MOKA_FILES`): one per file. */
export const editorKey = (project: string, path: string): string => `${project}\n${path}`

/** The editor of that key holds unsaved text. */
export const isDirty = (key: string): boolean => !!dirty[key]

/** The editors with unsaved text. */
export const dirtyKeys = (): string[] => Object.keys(dirty).filter((key) => dirty[key])

/** The editor's text now, if the file has one open (a markdown file's rendered view shows it). */
export const editorText = (key: string): string | undefined => live.get(key)?.view.state.sliceDoc()

/** Lets the editor of a closed tab go (its text with it). */
export function disposeEditor(key: string): void {
  const one = live.get(key)
  if (!one) return
  live.delete(key)
  one.view.destroy()
  one.host.remove()
  setDirty(key, undefined!)
  setClash(key, undefined)
}

/** A file moved (the file tree): its editor follows it. */
export function moveEditor(from: string, to: string, path: string): void {
  const one = live.get(from)
  if (!one || live.has(to)) return
  live.delete(from)
  one.key = to
  one.path = path
  live.set(to, one)
  setDirty(to, !!dirty[from])
  setDirty(from, undefined!)
  setClash(to, clash[from])
  setClash(from, undefined)
}

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
const base64Of = (bytes: Uint8Array) => {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}
const sha256 = async (bytes: Uint8Array) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
const hasBom = (bytes: Uint8Array) => bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
/** Text as read (UTF-8; a byte order mark left out). */
const textOf = (bytes: Uint8Array) => new TextDecoder('utf-8').decode(bytes)

/** What the file's text is saved as: UTF-8, its line ends (the editor's separator), its byte order mark if it had one. */
function bytesToSave(one: Live): Uint8Array {
  const text = new TextEncoder().encode(one.view.state.sliceDoc())
  if (!one.bom) return text
  const bytes = new Uint8Array(text.length + 3)
  bytes.set([0xef, 0xbb, 0xbf])
  bytes.set(text, 3)
  return bytes
}

/**
 * Saves the editor of `key`; false when it could not. A file changed on
 * disk since is not written over: the tab asks first (`clash`).
 */
export async function saveEditor(key: string): Promise<boolean> {
  const one = live.get(key)
  if (!one) return false
  if (one.saving) return one.saving
  const saving = (async (): Promise<boolean> => {
    const doc = one.view.state.doc
    const bytes = bytesToSave(one)
    try {
      await api.change(
        one.place,
        { op: 'save', path: one.path, data: base64Of(bytes), ...(!one.force && { base: one.base }) },
      )
      if (live.get(one.key) !== one) return false
    } catch (error) {
      if (live.get(one.key) !== one) return false
      const message = errorText(error)
      if (message.includes(CHANGED_ON_DISK)) {
        const now = await api.bytes(one.place, one.path).catch(() => undefined)
        if (live.get(one.key) !== one) return false
        one.force = false
        if (now?.data === undefined) {
          notify(`Could not save ${one.path}: file changed on disk and cannot be read`)
        } else {
          const read = bytesOf(now.data)
          const base = await sha256(read)
          if (live.get(one.key) !== one) return false
          setClash(one.key, { base, text: textOf(read) })
        }
      } else notify(`Could not save ${one.path}: ${message}`)
      return false
    }
    const base = await sha256(bytes)
    if (live.get(one.key) !== one) return false
    one.base = base
    one.saved = doc
    one.force = false
    setClash(one.key, undefined)
    setDirty(one.key, !one.view.state.doc.eq(doc))
    return true
  })()
  one.saving = saving
  try {
    return await saving
  } finally {
    if (one.saving === saving) one.saving = undefined
  }
}

/** Replaces the editor's text with the file's (read again, or "Take theirs"), keeping the cursor where it can. */
function takeText(one: Live, key: string, text: string, base: string) {
  const state = one.view.state
  const head = Math.min(state.selection.main.head, text.length)
  one.view.dispatch({ changes: { from: 0, to: state.doc.length, insert: text }, selection: { anchor: head } })
  one.base = base
  one.saved = one.view.state.doc
  one.force = false
  setDirty(key, false)
  setClash(key, undefined)
}

/** The line separator of `text`: CRLF when its first line ends so, else LF (the editor joins lines with it on save). */
const separatorOf = (text: string) => (/^[^\n]*\r\n/.test(text) ? '\r\n' : '\n')

function make(key: string, place: Place, path: string, text: string, base: string, bom: boolean, onSaved: () => void): Live {
  const look = new Compartment()
  const language = new Compartment()
  const one = {} as Live
  // In a shadow root: CodeMirror's styles are then a constructed style sheet, which the
  // CSP allows (in the document they would be a <style> tag, refused). The settings'
  // CSS variables (colors, fonts, sizes) still reach in.
  const host = document.createElement('div')
  host.className = 'editor-host h-full'
  const shadow = host.attachShadow({ mode: 'open' })
  const view = new EditorView({
    root: shadow,
    parent: shadow,
    state: EditorState.create({
      doc: text,
      extensions: [
        // A CRLF file stays CRLF (the editor's own lines are joined so on save).
        separatorOf(text) === '\r\n' ? EditorState.lineSeparator.of('\r\n') : [],
        lineNumbers(),
        foldGutter(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        closeBrackets(),
        autocompletion({ activateOnTyping: false }),
        rectangularSelection(),
        crosshairCursor(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        search({ top: true }),
        keymap.of([
          {
            key: 'Mod-s',
            preventDefault: true,
            run: () => (void saveEditor(one.key).then((saved) => saved && onSaved()), true),
          },
          ...closeBracketsKeymap,
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          indentWithTab,
        ]),
        frameLook,
        look.of([]),
        language.of([]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) setDirty(one.key, !update.state.doc.eq(one.saved))
        }),
      ],
    }),
  })
  Object.assign(one, { key, view, host, place, path, base, saved: view.state.doc, bom, force: false, look, language })
  live.set(key, one)
  // Its language, once loaded (each one is its own chunk, fetched the first time).
  const name = path.split('/').pop() ?? path
  // A Containerfile: ours (its RUN lines as shell); language-data knows `Dockerfile` alone, and no shell in it.
  if (text.length <= LANGUAGE_LIMIT && isDockerfile(name)) view.dispatch({ effects: language.reconfigure(dockerfile()) })
  const found = text.length > LANGUAGE_LIMIT || isDockerfile(name) ? null : LanguageDescription.matchFilename(languages, name)
  if (found)
    void found.load().then((support) => {
      if (live.get(one.key) !== one) return
      view.dispatch({ effects: language.reconfigure(support) })
    })
  return one
}

/**
 * The editor of a text file: `data`, its bytes as last read (base64). Bytes
 * read again that differ from what it was opened with replace the text
 * when nothing is unsaved; else the tab asks.
 */
export function Editor(props: { place: Place; path: string; data: string; focus: boolean; onSaved: () => void }) {
  let pane!: HTMLDivElement
  const key = () => editorKey(placeKey(props.place), props.path)
  onMount(() => {
    // The bytes read: a new editor, or the one kept, told what is on disk now.
    createEffect(() => {
      const data = props.data
      const id = key()
      const bytes = bytesOf(data)
      let cancelled = false
      onCleanup(() => {
        cancelled = true
      })
      void sha256(bytes).then((base) => {
        if (cancelled || key() !== id || props.data !== data) return
        let one = live.get(id)
        if (!one) {
          one = make(id, props.place, props.path, textOf(bytes), base, hasBom(bytes), () => props.onSaved())
          void syntaxLook(codeTheme()).then((look) => live.get(id) === one && one!.view.dispatch({ effects: one!.look.reconfigure(look) }))
        } else if (base !== one.base && base !== clash[id]?.base) {
          if (dirty[id]) {
            one.force = false
            setClash(id, { base, text: textOf(bytes) })
          } else takeText(one, id, textOf(bytes), base)
        }
        if (one.host.parentElement !== pane) {
          pane.replaceChildren(one.host)
          one.view.requestMeasure()
        }
        if (props.focus) one.view.focus()
      })
    })
  })
  // The code theme of the settings.
  createEffect(() => {
    const name = codeTheme()
    const id = key()
    void syntaxLook(name).then((look) => {
      const one = live.get(id)
      if (one && codeTheme() === name) one.view.dispatch({ effects: one.look.reconfigure(look) })
    })
  })
  createEffect(() => {
    if (props.focus) queueMicrotask(() => live.get(key())?.view.focus())
  })
  onCleanup(() => {
    // The editor stays alive for the next time its tab shows.
    pane.replaceChildren()
  })
  const keepMine = () => {
    const id = key()
    const one = live.get(id)
    if (!one) return
    one.force = true
    setClash(id, undefined)
  }
  const takeTheirs = () => {
    const id = key()
    const one = live.get(id)
    const now = clash[id]
    if (one && now) takeText(one, id, now.text, now.base)
  }
  return (
    <div class="flex h-full min-h-0 flex-col">
      <Show when={clash[key()]}>
        <div class="flex shrink-0 items-center gap-3 border-b border-line bg-panel px-4 py-1.5 text-small" role="alert">
          <span class="flex-1 text-attention">Changed on disk while you edit it.</span>
          <button type="button" class="rounded-ui px-2 py-0.5 text-text hover:bg-hover hover:text-bright" onClick={takeTheirs}>
            Take theirs
          </button>
          <button type="button" class="rounded-ui px-2 py-0.5 text-text hover:bg-hover hover:text-bright" onClick={keepMine}>
            Keep mine
          </button>
        </div>
      </Show>
      <div ref={pane} class="min-h-0 flex-1" />
    </div>
  )
}
