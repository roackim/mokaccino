/**
 * The chat's shells (its bash commands), under the input: how many run ("2
 * shells", "0 shells"). A click lists them above as their bash lines: the
 * running ones, then "250 finished", folded until unfolded; a click on one
 * opens its output in a terminal tab, ✕ stops one that runs. Only this chat's.
 */
import { Check, ChevronDown, ChevronRight, LoaderCircle, SquareTerminal, X } from 'lucide-solid'
import { createMemo, createSignal, For, onCleanup, onMount, Show } from 'solid-js'
import { durationText, useSeconds } from '../clock'
import { callSummary, resultStatus } from '../tools'
import { shellRuns, type Tool } from '../transcript'
import { ToolIcon } from './ui/ToolIcon'

export function Shells(props: {
  /** The chat's bash commands, newest first. */
  shells: Tool[]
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
  const runningOnes = createMemo(() => props.shells.filter(shellRuns))
  const ended = createMemo(() => props.shells.filter((tool) => !shellRuns(tool)))
  const running = () => runningOnes().length
  // The finished ones folded each time the list opens; a click unfolds them.
  const [folded, setFolded] = createSignal(true)
  /** The active ones only: those that run. */
  const label = () => `${running()} ${running() === 1 ? 'shell' : 'shells'}`
  return (
    <Show when={props.shells.length}>
      <div ref={root} class="relative flex shrink-0">
        <button
          type="button"
          class={`flex h-7 items-center gap-1.5 rounded-ui px-1.5 text-label hover:bg-hover hover:text-bright ${open() ? 'bg-hover text-bright' : running() ? 'text-doing' : 'text-muted'}`}
          aria-expanded={open()}
          title={`${running()} running, ${ended().length} finished`}
          onClick={() => {
            setFolded(true)
            setOpen(!open())
          }}
        >
          <Show when={running()} fallback={<SquareTerminal size={13} />}>
            <LoaderCircle size={13} class="animate-spin" />
          </Show>
          {label()}
        </button>
        <Show when={open()}>
          <div class="absolute bottom-full left-0 z-30 mb-1 flex max-h-[50vh] w-[min(36rem,80vw)] flex-col overflow-y-auto rounded-box border border-edge bg-panel p-1 font-mono text-small shadow-lg shadow-black">
            <For each={runningOnes()}>{(tool) => <Row tool={tool} onOpen={props.onOpen} onStop={props.onStop} />}</For>
            <Show when={ended().length}>
              <Show when={runningOnes().length}>
                <div class="mx-2 my-1 border-t border-line" />
              </Show>
              <button
                type="button"
                class="flex h-7 shrink-0 items-center gap-1.5 rounded-ui px-2 font-ui text-label text-muted hover:bg-raised hover:text-bright"
                aria-expanded={!folded()}
                onClick={() => setFolded(!folded())}
              >
                <Show when={folded()} fallback={<ChevronDown size={13} />}>
                  <ChevronRight size={13} />
                </Show>
                {ended().length} finished
              </button>
              <Show when={!folded()}>
                <For each={ended()}>{(tool) => <Row tool={tool} onOpen={props.onOpen} onStop={props.onStop} />}</For>
              </Show>
            </Show>
          </div>
        </Show>
      </div>
    </Show>
  )
}

/** The command as the row shows it: without a leading `cd <folder> &&` (the project's, usually), nor "(background)" (its job says it). */
function shown(args: string): string {
  return callSummary('bash', args)
    .replace(/^cd\s+\S+\s*&&\s*/, '')
    .replace(/ \(background\)$/, '')
}

/** A shell, as its bash line in the chat: icon and name in its tone, the command, how it stands. */
function Row(props: { tool: Tool; onOpen: (call: string) => void; onStop: (call: string) => void }) {
  const runs = () => shellRuns(props.tool)
  const seconds = useSeconds(() => (runs() ? (props.tool.background?.started ?? props.tool.started) : undefined))
  /** How it ended: a failure in words, a success as a check. */
  const ended = () => {
    const background = props.tool.background?.ended
    if (background) {
      if (background.outcome === 'done') return background.code === 0 ? null : { text: `exit ${background.code}`, tone: 'text-failed' }
      return { text: background.outcome === 'failed' ? 'failed' : 'stopped', tone: background.outcome === 'failed' ? 'text-failed' : 'text-muted' }
    }
    if (!props.tool.outcome) return null
    const status = resultStatus(props.tool.outcome, props.tool.output).status
    if (status === 'ok' || status === 'exit 0') return null
    if (status.startsWith('exit ')) return { text: status, tone: 'text-failed' }
    return { text: status === 'error' ? 'failed' : status, tone: status === 'error' ? 'text-failed' : 'text-muted' }
  }
  const tone = () => (runs() ? 'text-doing' : (ended()?.tone ?? 'text-done'))
  return (
    <div class="flex h-7 shrink-0 items-center rounded-ui hover:bg-raised">
      <button
        type="button"
        class="flex h-full min-w-0 flex-1 items-center gap-2 pr-1 pl-2 text-left"
        title={`$ ${callSummary('bash', props.tool.args)}\nOpen in a terminal tab`}
        aria-label={`Open the output of ${shown(props.tool.args)} in a terminal tab`}
        onClick={() => props.onOpen(props.tool.id)}
      >
        <ToolIcon name="bash" class={tone()} />
        <span class="min-w-0 flex-1 truncate text-muted">{shown(props.tool.args)}</span>
        <span class="flex shrink-0 items-center gap-1.5 font-ui">
          <Show when={props.tool.background}>
            <span class="text-muted">{props.tool.background!.job}</span>
          </Show>
          <Show
            when={runs()}
            fallback={
              <Show when={ended()} fallback={<Check size={13} class="text-done" />}>
                {(how) => <span class={how().tone}>{how().text}</span>}
              </Show>
            }
          >
            <span class="text-doing tabular-nums">{durationText(seconds())}</span>
          </Show>
        </span>
      </button>
      <Show when={runs()}>
        <button
          type="button"
          class="mr-0.5 flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-failed"
          title="Stop it"
          aria-label={`Stop ${shown(props.tool.args)}`}
          onClick={() => props.onStop(props.tool.id)}
        >
          <X size={13} />
        </button>
      </Show>
    </div>
  )
}
