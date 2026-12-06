import { Check, ChevronDown } from 'lucide-solid'
import { createMemo, createResource, createSignal, For, onCleanup, Show } from 'solid-js'
import { paint } from './SettingsRow'

interface Installed {
  all: string[]
  /** Those whose letters are all one width. */
  mono: Set<string>
  /** Why there is no list (the system would not give it). */
  error?: string
}

let installed: Promise<Installed> | undefined

/** The installed fonts' families, read once (Chromium's local font access, the one permission allowed). */
function fonts(): Promise<Installed> {
  installed ??= (async () => {
    const query = (window as unknown as { queryLocalFonts?: () => Promise<{ family: string }[]> }).queryLocalFonts
    if (!query) return { all: [], mono: new Set<string>(), error: 'This system does not list its fonts.' }
    try {
      const all = [...new Set((await query.call(window)).map((font) => font.family))].sort((a, b) => a.localeCompare(b))
      // Monospace: a narrow and a wide letter measure the same (serif behind it, so a font that fails is not).
      const context = document.createElement('canvas').getContext('2d')!
      const width = (family: string, text: string) => {
        context.font = `16px "${family}", serif`
        return context.measureText(text).width
      }
      const mono = new Set(all.filter((family) => Math.abs(width(family, 'iiiiii') - width(family, 'WWWWWW')) < 0.5))
      return { all, mono }
    } catch {
      return { all: [], mono: new Set<string>(), error: 'The fonts could not be listed.' }
    }
  })()
  return installed
}

/** A font family's CSS: the family, the bundled font behind it. */
const css = (family: string, fallback: string) => (family ? `"${family}", ${fallback}` : fallback)

/**
 * A font: the button shows it in its own face; the list (search at the top)
 * shows each so. `mono`: monospace fonts only. Empty value: the bundled font.
 * A name typed that is not listed can still be used (Enter).
 */
export function FontPicker(props: {
  label: string
  value: string
  /** The bundled font's name, and its CSS family. */
  bundled: string
  css: string
  mono?: boolean
  onPick: (family: string) => void
}) {
  const [open, setOpen] = createSignal(false)
  const [query, setQuery] = createSignal('')
  const [list] = createResource(open, () => fonts())
  let root!: HTMLDivElement
  let search: HTMLInputElement | undefined

  const matches = createMemo(() => {
    const found = list()
    if (!found) return []
    const words = query().toLowerCase().trim()
    return found.all
      .filter((family) => !props.mono || found.mono.has(family))
      .filter((family) => !words || family.toLowerCase().includes(words))
      .slice(0, 200)
  })
  /** A typed name not in the list: offered as is. */
  const typed = () => {
    const name = query().trim()
    return name && !matches().some((family) => family.toLowerCase() === name.toLowerCase()) ? name : ''
  }

  const show = () => {
    setQuery('')
    setOpen(true)
    queueMicrotask(() => search?.focus())
  }
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) root.querySelector<HTMLElement>('button')?.focus()
  }
  const pick = (family: string) => {
    close()
    if (family !== props.value) props.onPick(family)
  }
  const outside = (event: MouseEvent) => open() && !root.contains(event.target as Node) && close(false)
  document.addEventListener('mousedown', outside)
  onCleanup(() => document.removeEventListener('mousedown', outside))

  // ↑ ↓ through the search and the rows; Esc closes.
  const move = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const stops = [search!, ...root.querySelectorAll<HTMLElement>('[role=option]')]
    const at = stops.indexOf(document.activeElement as HTMLElement)
    stops[Math.max(0, Math.min(stops.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))]?.focus()
  }

  return (
    <div
      ref={root}
      class="relative"
      onKeyDown={(event) => open() && move(event)}
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null
        if (open() && to && !root.contains(to)) close(false)
      }}
    >
      <button
        type="button"
        class="field flex h-8 w-56 items-center gap-2 text-left"
        aria-label={`${props.label}: ${props.value || props.bundled}`}
        aria-haspopup="listbox"
        aria-expanded={open()}
        onClick={() => (open() ? close() : show())}
      >
        <span class="min-w-0 flex-1 truncate" ref={(element) => paint(element, 'font-family', () => css(props.value, props.css))}>
          {props.value || props.bundled}
        </span>
        <ChevronDown size={13} class="shrink-0 text-muted" />
      </button>
      <Show when={open()}>
        <div class="pop absolute top-full right-0 z-20 mt-1 flex max-h-80 w-72 flex-col rounded-box border border-edge bg-panel p-1.5 text-[13px] shadow-2xl shadow-black">
          <input
            ref={search}
            class="field mb-1.5 h-7 text-[13px]"
            placeholder="Search the fonts…"
            aria-label={`Search: ${props.label}`}
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return
              event.preventDefault()
              const first = matches()[0] || typed()
              if (first) pick(first)
            }}
          />
          <div role="listbox" aria-label={props.label} class="min-h-0 flex-1 overflow-y-auto">
            <Show when={!query().trim()}>
              <Option family="" label={`${props.bundled} (default)`} css={props.css} chosen={!props.value} onPick={pick} />
            </Show>
            <For each={matches()}>
              {(family) => <Option family={family} label={family} css={props.css} chosen={family === props.value} onPick={pick} />}
            </For>
            {/* A name not listed: used as typed. */}
            <Show when={typed()}>
              {(name) => <Option family={name()} label={`Use “${name()}”`} css={props.css} chosen={false} onPick={pick} />}
            </Show>
            <Show when={list.loading}>
              <div class="px-2.5 py-1.5 text-muted">Reading the fonts…</div>
            </Show>
            <Show when={list()?.error}>{(error) => <div class="px-2.5 py-1.5 text-muted">{error()}</div>}</Show>
            <Show when={list() && !list()!.error && !matches().length && !typed() && query().trim()}>
              <div class="px-2.5 py-1.5 text-muted">No font matches.</div>
            </Show>
          </div>
        </div>
      </Show>
    </div>
  )
}

/** A row: the font's name in its own face. */
function Option(props: { family: string; label: string; css: string; chosen: boolean; onPick: (family: string) => void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={props.chosen}
      class="flex w-full items-center gap-2 rounded-ui px-2.5 py-1 text-left text-text hover:bg-hover hover:text-bright focus:bg-hover focus:text-bright focus:outline-none"
      onClick={() => props.onPick(props.family)}
    >
      <span class="min-w-0 flex-1 truncate" ref={(element) => paint(element, 'font-family', () => css(props.family, props.css))}>
        {props.label}
      </span>
      <Show when={props.chosen}>
        <Check size={13} class="shrink-0 text-accent" />
      </Show>
    </button>
  )
}
