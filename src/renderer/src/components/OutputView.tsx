/**
 * A bash call's output in a tab, as a terminal shows it (its colors, its
 * escapes), read only: the command, then what it prints, live while it
 * runs, then how it ended.
 */
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { createEffect, createSignal, onCleanup, onMount, Show, untrack } from 'solid-js'
import type { TerminalColor } from '../../../shared'
import { api } from '../api'
import { bashCommand, resultStatus, streams } from '../tools'
import type { Tool } from '../transcript'
import { ContextMenu } from './ContextMenu'
import { fontsReady, loadWebgl, theme } from './TerminalView'

const DIM = '\x1b[2m'
const RED = '\x1b[31m'
const RESET = '\x1b[0m'

/** The output once the call ended (moka's `[stdout]` / `[stderr]` sections, stderr in red), and how it ended. */
function finished(tool: Tool): { text: string; end: string; failed: boolean; output: string } {
  const { status, output } = resultStatus(tool.outcome!, tool.output)
  const text = streams(output)
    .map((stream) => (stream.name === 'stderr' ? `${RED}${stream.text}${RESET}` : stream.text))
    .join('\n')
  return { text, end: status === 'ok' ? 'done' : status, failed: status !== 'ok' && status !== 'exit 0', output }
}

/** The terminal's colors, no cursor: nothing is typed here. */
const look = (colors: Record<TerminalColor, string>, accent: string) => ({ ...theme(colors, accent), cursor: 'transparent', cursorAccent: 'transparent' })

export function OutputView(props: {
  /** The call, as the transcript has it now; undefined: not (or no longer) there. */
  tool: Tool | undefined
  fontFamily: string
  fontSize: number
  lineHeight: number
  accent: string
  bold: boolean
  colors: Record<TerminalColor, string>
}) {
  let pane!: HTMLDivElement
  const host = document.createElement('div')
  host.className = 'terminal-host h-full w-full'
  // The look as the tab opens (the colors follow the settings, below).
  const term = untrack(
    () =>
      new Terminal({
        fontFamily: props.fontFamily,
        fontSize: props.fontSize,
        lineHeight: props.lineHeight,
        fontWeight: props.bold ? 'bold' : 'normal',
        theme: look(props.colors, props.accent),
        disableStdin: true,
        cursorBlink: false,
        cursorInactiveStyle: 'none',
        convertEol: true,
        scrollback: 50000,
      }),
  )
  const fit = new FitAddon()
  term.loadAddon(fit)
  let alive = true
  loadWebgl(term, () => alive)
  term.attachCustomKeyEventHandler((event) => {
    if (event.type === 'keydown' && event.ctrlKey && event.key.toLowerCase() === 'c' && term.hasSelection()) {
      void api.copy(term.getSelection())
      return false
    }
    return true
  })

  /** The output written so far, as it streamed. */
  let written = ''
  /** It was seen running: what streamed stays (stdout and stderr as they came), only the end is added. */
  let streamed = false
  let headed = false
  let missing = false
  let ended = false
  let opened = false
  const draw = () => {
    const tool = props.tool
    if (!opened) return
    if (!tool) {
      if (!missing)
        term.write(`${headed ? '\n' : ''}${DIM}This call is no longer in the conversation.${RESET}`)
      missing = true
      return
    }
    if (missing) {
      term.reset()
      headed = false
      written = ''
      streamed = false
      ended = false
      missing = false
    }
    if (ended) return
    if (!headed) term.write(`${DIM}$ ${bashCommand(tool.args)}${RESET}\n`)
    headed = true
    // A background command: its own output and end (the call itself answered at once).
    const background = tool.background
    const live = background ? background.output : tool.output
    if (live.length > written.length && live.startsWith(written) && (background || tool.state !== 'done')) {
      term.write(live.slice(written.length))
      written = live
      streamed = true
    }
    if (background ? !background.ended : tool.state !== 'done') return
    ended = true
    if (background) {
      const end = background.ended!
      const ok = end.outcome === 'done' && end.code === 0
      const how = end.outcome === 'done' ? `exit ${end.code}` : end.outcome === 'failed' ? `failed: ${end.how}` : end.how.startsWith('stopped') ? end.how : 'stopped'
      term.write(`\n${ok || end.outcome === 'killed' || end.outcome === 'gone' ? DIM : RED}[${how}]${RESET}\n`)
      return
    }
    const { text, end, failed, output } = finished(tool)
    if (!streamed) term.write(text)
    else {
      let suffix = ''
      if (text.startsWith(written)) suffix = text.slice(written.length)
      else if (output.startsWith(written)) suffix = output.slice(written.length)
      if (suffix) term.write(suffix)
    }
    term.write(`\n${failed ? RED : DIM}[${end}]${RESET}\n`)
  }

  onMount(() => {
    pane.append(host)
    void fontsReady(term.options.fontFamily!, term.options.fontSize!).then(() => {
      if (!alive) return
      term.open(host)
      refit()
      opened = true
      draw()
    })
    const refit = () => {
      if (!pane.isConnected || !pane.clientWidth || !pane.clientHeight) return
      try {
        fit.fit()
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
    onCleanup(() => {
      alive = false
      observer.disconnect()
      cancelAnimationFrame(frame)
      term.dispose()
      host.remove()
    })
  })
  // The output as it streams, then its end.
  createEffect(() => {
    void props.tool?.output
    void props.tool?.state
    void props.tool?.background?.output
    void props.tool?.background?.ended
    draw()
  })
  // The font follows the settings, once its faces are ready for xterm to measure.
  createEffect(() => {
    const family = props.fontFamily
    const size = props.fontSize
    const line = props.lineHeight
    const weight = props.bold ? 'bold' : 'normal'
    const options = term.options
    if (options.fontFamily === family && options.fontSize === size && options.lineHeight === line && options.fontWeight === weight) return
    let disposed = false
    onCleanup(() => {
      disposed = true
    })
    void fontsReady(family, size).then(() => {
      if (disposed || !alive) return
      options.fontFamily = family
      options.fontSize = size
      options.lineHeight = line
      options.fontWeight = weight
      term.clearTextureAtlas()
      try {
        fit.fit()
      } catch {
        // Not laid out yet.
      }
    })
  })
  createEffect(() => {
    term.options.theme = look(props.colors, props.accent)
  })

  const [menu, setMenu] = createSignal<{ x: number; y: number; selected: boolean }>()
  return (
    <>
      <div
        ref={pane}
        class="terminal-view min-h-0 flex-1 overflow-hidden bg-bg py-1 pl-3"
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu({ x: event.clientX, y: event.clientY, selected: term.hasSelection() })
        }}
      />
      <Show when={menu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'Copy', act: 'copy' as const, hint: 'Ctrl+C', disabled: !at().selected },
              { label: 'Select all', act: 'all' as const },
            ]}
            onAct={(act) => {
              setMenu(undefined)
              if (act === 'copy') void api.copy(term.getSelection())
              else term.selectAll()
            }}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </>
  )
}
