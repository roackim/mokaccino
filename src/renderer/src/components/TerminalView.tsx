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
import { createEffect, onCleanup, onMount } from 'solid-js'

const api = window.mokaccino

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

/** The window's colors, as the theme (STYLE.md): flat black, the text's grays, the accents for ANSI. */
const THEME = {
  background: '#000000',
  foreground: '#d9d9d9',
  cursor: '#f2f2f2',
  cursorAccent: '#000000',
  selectionBackground: '#3a3a3a',
  black: '#1c1c1c',
  red: '#ff6464',
  green: '#5fd38a',
  yellow: '#f5c84c',
  blue: '#5aa9ff',
  magenta: '#906bff',
  cyan: '#3fd4c0',
  white: '#d9d9d9',
  brightBlack: '#808080',
  brightRed: '#ff8a8a',
  brightGreen: '#89ff57',
  brightYellow: '#ffd479',
  brightBlue: '#8cc4ff',
  brightMagenta: '#b39bff',
  brightCyan: '#7ee8da',
  brightWhite: '#f2f2f2',
}

/** Keys the app keeps from the shell (all others go to it, Ctrl+W, Ctrl+E… included). */
const appKey = (event: KeyboardEvent): boolean =>
  event.ctrlKey &&
  !event.altKey &&
  (event.key === '`' ||
    event.key === ',' ||
    /^[0-9]$/.test(event.key) ||
    (event.shiftKey && ['o', 'c', 'v'].includes(event.key.toLowerCase())))

function make(id: string, font: { family: string; size: number }): Live {
  const host = document.createElement('div')
  host.className = 'terminal-host h-full w-full'
  const term = new Terminal({
    fontFamily: font.family,
    fontSize: font.size,
    theme: THEME,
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
const fontsReady = (family: string, size: number): Promise<unknown> =>
  Promise.all(['', 'bold ', 'italic ', 'italic bold '].map((face) => document.fonts.load(`${face}${size}px ${family}`))).catch(() => {})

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

export function TerminalView(props: { id: string; fontFamily: string; fontSize: number; focus: boolean }) {
  let pane!: HTMLDivElement
  onMount(() => {
    const existing = live.get(props.id)
    const one = existing ?? make(props.id, { family: props.fontFamily, size: props.fontSize })
    pane.append(one.host)
    if (!existing) {
      // WebGL before opening: xterm's DOM renderer would add <style> elements, which the CSP refuses.
      try {
        const webgl = new WebglAddon()
        webgl.onContextLoss(() => webgl.dispose())
        one.term.loadAddon(webgl)
      } catch {
        // No WebGL: xterm's own renderer.
      }
      const opened = fontsReady(props.fontFamily, props.fontSize).then(() => {
        if (live.get(props.id) !== one) return
        one.term.open(one.host)
        refit()
        if (props.focus) one.term.focus()
      })
      void opened.then(() => api.replayTerminal(props.id)).then(
        ({ data, exit }) => {
          one.term.write(data)
          one.replayed = true
          if (exit !== undefined) one.term.write(ended(exit))
        },
        () => {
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
    const one = live.get(props.id)
    if (!one || (one.term.options.fontFamily === family && one.term.options.fontSize === size)) return
    void fontsReady(family, size).then(() => {
      one.term.options.fontFamily = family
      one.term.options.fontSize = size
      one.term.clearTextureAtlas()
      try {
        one.fit.fit()
      } catch {
        // Not laid out yet.
      }
    })
  })
  createEffect(() => {
    if (props.focus) queueMicrotask(() => live.get(props.id)?.term.focus())
  })
  return <div ref={pane} class="terminal-view min-h-0 flex-1 overflow-hidden bg-bg py-1 pl-3" />
}
