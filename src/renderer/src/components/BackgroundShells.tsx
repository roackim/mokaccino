/**
 * The chat's background commands, under the input (as Claude Code's): "3
 * background shells" while some run; a click lists them above, each with
 * how long it runs, its output in a terminal tab, and a way to stop it.
 */
import { LoaderCircle, SquareTerminal, X } from 'lucide-solid'
import { createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { durationText, useSeconds } from '../clock'
import { callSummary } from '../tools'
import type { Tool } from '../transcript'

export function BackgroundShells(props: {
  /** The background commands still running. */
  running: Tool[]
  onOpen: (call: string) => void
  onStop: (call: string) => void
}) {
  const [open, setOpen] = createSignal(false)
  let root!: HTMLDivElement
  onMount(() => {
    const outside = (event: Event) => open() && !root.contains(event.target as Node) && setOpen(false)
    const key = (event: KeyboardEvent) => {
      if (!open() || event.key !== 'Escape') return
      event.preventDefault()
      setOpen(false)
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('keydown', key, true)
    onCleanup(() => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('keydown', key, true)
    })
  })
  const count = () => props.running.length
  return (
    <Show when={count()}>
      <div ref={root} class="relative flex shrink-0">
        <button
          type="button"
          class={`flex h-7 items-center gap-1.5 rounded-ui px-1.5 text-label hover:bg-hover hover:text-bright ${open() ? 'bg-hover text-bright' : 'text-doing'}`}
          aria-expanded={open()}
          onClick={() => setOpen(!open())}
        >
          <LoaderCircle size={13} class="animate-spin" />
          {count() === 1 ? '1 background shell' : `${count()} background shells`}
        </button>
        <Show when={open()}>
          <div class="absolute bottom-full left-0 z-30 mb-1 flex w-[min(34rem,80vw)] flex-col rounded-box border border-edge bg-panel p-1 shadow-lg shadow-black">
            <For each={props.running}>{(tool) => <Row tool={tool} onOpen={props.onOpen} onStop={props.onStop} />}</For>
          </div>
        </Show>
      </div>
    </Show>
  )
}

function Row(props: { tool: Tool; onOpen: (call: string) => void; onStop: (call: string) => void }) {
  const seconds = useSeconds(() => props.tool.background?.started)
  const command = () => callSummary('bash', props.tool.args)
  return (
    <div class="group/shell flex h-8 items-center gap-2 rounded-ui pr-1 pl-2 hover:bg-raised">
      <span class="shrink-0 font-mono text-small text-muted">{props.tool.background?.job}</span>
      <button
        type="button"
        class="min-w-0 flex-1 truncate text-left font-mono text-label text-text hover:text-bright"
        title={`$ ${command()}`}
        onClick={() => props.onOpen(props.tool.id)}
      >
        {command()}
      </button>
      <span class="shrink-0 text-small text-muted tabular-nums">{durationText(seconds())}</span>
      <button
        type="button"
        class="flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
        title="Open in a terminal tab"
        aria-label={`Open the output of ${props.tool.background?.job} in a terminal tab`}
        onClick={() => props.onOpen(props.tool.id)}
      >
        <SquareTerminal size={14} />
      </button>
      <button
        type="button"
        class="flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-failed"
        title="Stop it"
        aria-label={`Stop ${props.tool.background?.job}`}
        onClick={() => props.onStop(props.tool.id)}
      >
        <X size={14} />
      </button>
    </div>
  )
}
