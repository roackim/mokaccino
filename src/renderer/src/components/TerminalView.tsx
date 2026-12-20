/**
 * A terminal in a tab: xterm.js on the core's terminal (a login shell in the
 * project's folder, src/core/terminals.ts). Each terminal's xterm lives as
 * long as its tab: switching tabs or groups moves its element, so what it
 * shows and its scrollback stay.
 */
import { FitAddon } from '@xterm/addon-fit'
import { WebglAddon } from '@xterm/addon-webgl'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { createEffect, createSignal, onCleanup, onMount, Show, untrack } from 'solid-js'
import type { TerminalColor } from '../../../shared'
import { ContextMenu } from './ContextMenu'
import { api } from '../api'

interface Live {
  term: Terminal
  fit: FitAddon
  /** The element xterm draws in, moved into whichever pane shows it. */
  host: HTMLDivElement
  /** What came before the replay was read is in the replay: dropped. */
  replayed: boolean
}

const live = new Map<string, Live>()

// One listener for all terminals: their output, in order, then their end.
api.onTerminalData((id, data) => {
  const one = live.get(id)
  if (one?.replayed) one.term.write(data)
})
api.onTerminalExit((id, code) => {
  const one = live.get(id)
  if (one?.replayed) one.term.write(ended(code))
})

const ended = (code: number | null) => `\r\n\x1b[2m[ended${code === null ? '' : ` with ${code}`}]\x1b[0m\r\n`

/** xterm's theme: the terminal's colors (the settings'), the cursor in the accent. */
export const theme = (colors: Record<TerminalColor, string>, accent: string) => {
  const { selection, ...rest } = colors
  // A selection in negative: its color behind, the background's for the text.
  return { ...rest, cursor: accent, cursorAccent: colors.background, selectionBackground: selection, selectionForeground: colors.background }
}

/** Keys the app keeps from the shell (all others go to it, Ctrl+W, Ctrl+E… included). */
const appKey = (event: KeyboardEvent): boolean =>
  event.ctrlKey &&
  !event.altKey &&
  (event.key === '`' ||
    event.code === 'Backquote' ||
    event.key === ',' ||
    event.key === 'Tab' ||
    event.code === 'Backslash' ||
    /^[0-9]$/.test(event.key) ||
    (event.shiftKey && ['o', 'c', 'v', 'p'].includes(event.key.toLowerCase())))

interface Look {
  family: string
  size: number
  line: number
  accent: string
  bold: boolean
  colors: Record<TerminalColor, string>
}

function make(id: string, look: Look): Live {
  const host = document.createElement('div')
  host.className = 'terminal-host h-full w-full'
  const term = new Terminal({
    fontFamily: look.family,
    fontSize: look.size,
    lineHeight: look.line,
    theme: theme(look.colors, look.accent),
    fontWeight: look.bold ? 'bold' : 'normal',
    cursorBlink: true,
    scrollback: 5000,
    allowProposedApi: false,
  })
  const fit = new FitAddon()
  term.loadAddon(fit)
  const one: Live = { term, fit, host, replayed: false }
  term.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true
    // Ctrl+Shift+C copies the selection, Ctrl+Shift+V pastes (as in other Linux terminals).
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'c') {
      if (term.hasSelection()) void api.copy(term.getSelection())
      event.preventDefault()
      return false
    }
    if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'v') {
      event.preventDefault()
      void api.paste()
      return false
    }
    return !appKey(event)
  })
  term.onData((data) => void api.writeTerminal(id, data).catch(() => {}))
  term.onResize(({ cols, rows }) => void api.resizeTerminal(id, cols, rows).catch(() => {}))
  live.set(id, one)
  return one
}

/**
 * The font's four faces, loaded: a web font loads when the page uses it,
 * and a canvas does not count, so xterm would measure and draw with a
 * fallback (bold in another font, cells of the wrong width).
 */
export const fontsReady = (family: string, size: number): Promise<unknown> =>
  Promise.all(['', 'bold ', 'italic ', 'italic bold '].map((face) => document.fonts.load(`${face}${size}px ${family}`))).catch(() => {})

/**
 * WebGL, loaded before opening: xterm's DOM renderer would add <style>
 * elements, which the CSP refuses. Its context lost (a GPU reset): a new
 * one while `alive()`, three times at most, then xterm's own.
 */
export function loadWebgl(term: Terminal, alive: () => boolean, left = 3): void {
  try {
    const addon = new WebglAddon()
    addon.onContextLoss(() => {
      addon.dispose()
      if (left > 1 && alive()) loadWebgl(term, alive, left - 1)
    })
    term.loadAddon(addon)
  } catch {
    // No WebGL: xterm's own renderer.
  }
}

/** Forgets terminal `id`'s xterm (its tab closed). */
export function disposeTerminal(id: string): void {
  const one = live.get(id)
  if (!one) return
  live.delete(id)
  one.term.dispose()
  one.host.remove()
}

/** Ctrl+W in a terminal goes to its shell (delete a word), as the key it is. */
export function terminalHasFocus(): string | undefined {
  for (const [id, one] of live) if (one.host.contains(document.activeElement)) return id
  return undefined
}

export function TerminalView(props: {
  id: string
  fontFamily: string
  fontSize: number
  /** The line height, as code's (a multiple of the size). */
  lineHeight: number
  accent: string
  bold: boolean
  colors: Record<TerminalColor, string>
  focus: boolean
}) {
  let pane!: HTMLDivElement
  const id = untrack(() => props.id)
  onMount(() => {
    const existing = live.get(id)
    const one = existing ?? make(id, { family: props.fontFamily, size: props.fontSize, line: props.lineHeight, accent: props.accent, bold: props.bold, colors: props.colors })
    pane.append(one.host)
    if (!existing) {
      loadWebgl(one.term, () => live.get(id) === one)
      const opened = fontsReady(props.fontFamily, props.fontSize).then(() => {
        if (live.get(id) !== one) return
        one.term.open(one.host)
        refit()
        if (props.focus) one.term.focus()
      })
      void opened
        .then(() => {
          if (live.get(id) !== one) return undefined
          return api.replayTerminal(id)
        })
        .then(
          (replay) => {
            if (!replay || live.get(id) !== one) return
            const { data, exit } = replay
            one.term.write(data)
            one.replayed = true
            if (exit !== undefined) one.term.write(ended(exit))
          },
          () => {
            if (live.get(id) !== one) return
            one.replayed = true
            one.term.write('This terminal ended with the app.\r\n')
          },
        )
    }
    const refit = () => {
      if (!pane.isConnected || !pane.clientWidth || !pane.clientHeight) return
      try {
        one.fit.fit()
      } catch {
        // Not laid out yet.
      }
    }
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(refit)
    })
    observer.observe(pane)
    refit()
    onCleanup(() => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      // The element stays alive for the next pane that shows this terminal.
      one.host.remove()
    })
  })
  // The font follows the settings.
  createEffect(() => {
    const family = props.fontFamily
    const size = props.fontSize
    const line = props.lineHeight
    const weight = props.bold ? 'bold' : 'normal'
    const one = live.get(id)
    if (!one) return
    const options = one.term.options
    if (options.fontFamily === family && options.fontSize === size && options.lineHeight === line && options.fontWeight === weight) return
    void fontsReady(family, size).then(() => {
      if (live.get(id) !== one) return
      options.fontFamily = family
      options.fontSize = size
      options.lineHeight = line
      options.fontWeight = weight
      one.term.clearTextureAtlas()
      try {
        one.fit.fit()
      } catch {
        // Not laid out yet.
      }
    })
  })
  // The colors and the cursor follow the settings.
  createEffect(() => {
    const one = live.get(props.id)
    if (one) one.term.options.theme = theme(props.colors, props.accent)
  })
  createEffect(() => {
    if (props.focus) queueMicrotask(() => live.get(props.id)?.term.focus())
  })
  // The right-click menu: copy, paste, select all, clear.
  const [menu, setMenu] = createSignal<{ x: number; y: number; selected: boolean }>()
  const act = (action: 'copy' | 'paste' | 'all' | 'clear') => {
    setMenu(undefined)
    const term = live.get(props.id)?.term
    if (!term) return
    term.focus()
    if (action === 'copy' && term.hasSelection()) void api.copy(term.getSelection())
    else if (action === 'paste') void api.paste()
    else if (action === 'all') term.selectAll()
    else if (action === 'clear') term.clear()
  }
  return (
    <>
      <div
        ref={pane}
        class="terminal-view min-h-0 flex-1 overflow-hidden bg-bg py-1 pl-3"
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu({ x: event.clientX, y: event.clientY, selected: !!live.get(props.id)?.term.hasSelection() })
        }}
      />
      <Show when={menu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'Copy', act: 'copy', hint: 'Ctrl+Shift+C', disabled: !at().selected, focus: at().selected },
              { label: 'Paste', act: 'paste', hint: 'Ctrl+Shift+V', focus: !at().selected },
              'line',
              { label: 'Select all', act: 'all' },
              { label: 'Clear', act: 'clear' },
            ]}
            onAct={act}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </>
  )
}
