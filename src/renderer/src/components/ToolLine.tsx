import {
  Check,
  LoaderCircle,
  SquareTerminal,
  X,
} from 'lucide-solid'
import { createSignal, For, Match, Show, Switch } from 'solid-js'
import { bashCommand, callSummary, prettyArgs, resultStatus, streams } from '../tools'
import { diffStats } from '../views'
import type { Background, Tool } from '../transcript'
import { durationText, useSeconds } from '../clock'
import { useActions } from './Actions'
import { Diff } from './Diff'
import { showImage } from './Lightbox'
import { CopyButton } from './ui/CopyButton'
import { ToolIcon } from './ui/ToolIcon'
import { Fold } from './ui/Fold'

/**
 * `▣ bash pytest -x ✗ exit 1`: the tool colored by its state, what it does
 * muted, how it ended as a small mark. Expands to the arguments and the output; an edit
 * shows its diff inline, open once it is decided.
 */
export function ToolLine(props: { tool: Tool }) {
  const [closed, setClosed] = createSignal<boolean>()
  const actions = useActions()
  // While it waits, its diff is in the approval panel: no need to show it twice. Folded by the settings' choice too.
  const open = () =>
    !(closed() ?? (!props.tool.diff || props.tool.state === 'waiting' || actions?.expandEdits?.() === false))
  const setOpen = (value: boolean) => setClosed(!value)
  /** The image it read: shown by the settings' choice until the line is opened or folded by hand. */
  const image = () => {
    const shown = closed() === undefined ? actions?.previewImages?.() !== false : !closed()
    return shown ? props.tool.image : undefined
  }
  const result = () =>
    props.tool.outcome ? resultStatus(props.tool.outcome, props.tool.output) : { status: '', output: props.tool.output }
  const failed = () => {
    const status = result().status
    if (status === 'exit 0') return ''
    return status.startsWith('exit ') ? status : status === 'error' ? 'failed' : ''
  }

  /** moka's rule: doing is orange, done ok green, done not ok red; queued (not started yet) is muted. */
  const tone = () => {
    const background = props.tool.background
    if (background) {
      const ended = background.ended
      if (!ended) return 'text-doing'
      if (ended.outcome === 'done' && ended.code === 0) return 'text-done'
      return ended.outcome === 'killed' || ended.outcome === 'gone' ? 'text-muted' : 'text-failed'
    }
    if (props.tool.state === 'draft' || props.tool.state === 'called') return 'text-muted'
    if (props.tool.state !== 'done') return 'text-doing'
    if (failed()) return 'text-failed'
    if (['denied', 'stopped', 'cancelled'].includes(result().status)) return 'text-muted'
    return 'text-done'
  }

  /** The file a read, write or edit names: openable as a view. */
  const file = () => {
    if (!actions?.openFile || !['read', 'write', 'edit'].includes(props.tool.name)) return undefined
    try {
      const path = (JSON.parse(props.tool.args) as { path?: unknown }).path
      return typeof path === 'string' && path ? path : undefined
    } catch {
      return undefined
    }
  }

  /** Git-like `+x -y` line counts for write/edit calls. */
  const stats = () => {
    if (props.tool.name !== 'edit' && props.tool.name !== 'write') return undefined
    if (props.tool.diff) {
      const counts = diffStats(props.tool.diff)
      return counts.added || counts.removed ? counts : undefined
    }
    if (props.tool.name === 'write' && props.tool.state !== 'draft') {
      try {
        const content = (JSON.parse(props.tool.args) as { content?: unknown }).content
        if (typeof content === 'string' && content.length > 0) {
          const added = (content.endsWith('\n') ? content.slice(0, -1) : content).split('\n').length
          return { added, removed: 0 }
        }
      } catch {
        return undefined
      }
    }
    return undefined
  }

  return (
    <div class="trail font-mono text-trail">
      <button
        type="button"
        class="group/tool -mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-ui px-1.5 py-0.5 text-left leading-snug hover:bg-raised"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <span class="trail-icon">
          <ToolIcon name={props.tool.name} class={tone()} />
        </span>
        <span class={`shrink-0 ${tone()}`}>{props.tool.name || '…'}</span>
        {/* A read, write or edit: its file opens in a tab on a click on its name (the rest of the line folds). */}
        <Show when={file()} fallback={<span class="min-w-0 truncate text-muted">{callSummary(props.tool.name, props.tool.args)}</span>}>
          {(path) => (
            <span
              class="tool-file min-w-0 truncate text-muted"
              title={`Open ${path()}`}
              onClick={(event) => {
                event.stopPropagation()
                actions!.openFile!(path())
              }}
            >
              {callSummary(props.tool.name, props.tool.args)}
            </span>
          )}
        </Show>
        <Show when={stats()}>
          {(counts) => (
            <span class="flex shrink-0 items-center gap-1 font-mono text-meta">
              <Show when={counts().added > 0}>
                <span class="text-done">+{counts().added}</span>
              </Show>
              <Show when={counts().removed > 0}>
                <span class="text-failed">-{counts().removed}</span>
              </Show>
            </span>
          )}
        </Show>
        <span class="min-w-0 flex-1" />
        {/* A bash call: its output in a terminal tab (on hover). */}
        <Show when={props.tool.name === 'bash' && props.tool.id && actions?.openOutput}>
          <span
            role="button"
            tabIndex={0}
            class="hidden size-5 shrink-0 items-center justify-center rounded-ui text-muted group-hover/tool:flex hover:bg-hover hover:text-bright focus-visible:flex"
            title="Open in a terminal tab"
            aria-label="Open the output in a terminal tab"
            onClick={(event) => {
              event.stopPropagation()
              actions!.openOutput!(props.tool.id)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' && event.key !== ' ') return
              event.preventDefault()
              event.stopPropagation()
              actions!.openOutput!(props.tool.id)
            }}
          >
            <SquareTerminal size={13} />
          </span>
        </Show>
        <span class="flex shrink-0 items-center gap-1 pl-2 font-ui text-small">
          <Switch>
            <Match when={props.tool.background}>{(background) => <BackgroundState background={background()} />}</Match>
            <Match when={props.tool.state === 'waiting'}>
              <span class="text-attention">waiting for you</span>
            </Match>
            <Match when={props.tool.state === 'running'}>
              <LoaderCircle size={13} class="animate-spin text-doing" />
            </Match>
            <Match when={props.tool.state === 'done' && failed()}>
              <X size={13} class="text-failed" />
              <span class="text-failed">{failed()}</span>
            </Match>
            <Match when={props.tool.state === 'done' && ['denied', 'stopped', 'cancelled'].includes(result().status)}>
              <span class="text-muted">{result().status}</span>
            </Match>
            <Match when={props.tool.state === 'done'}>
              <Check size={13} class="text-done" />
            </Match>
          </Switch>
        </span>
      </button>
      <Show when={image()}>
        {(image) => (
          <div class="trail-image relative py-1 pl-6">
            <button
              type="button"
              title={`${image().name} (click to enlarge)`}
              aria-label={`The image ${props.tool.name} gave the model: ${image().name}, enlarge`}
              class="block cursor-zoom-in"
              onClick={() => showImage(image().url, image().name)}
            >
              <img
                src={image().url}
                alt={image().name}
                class="block max-h-40 max-w-60 rounded-ui border border-line object-contain"
              />
            </button>
          </div>
        )}
      </Show>
      <Show when={open()}>
        <Fold onFold={() => setOpen(false)} />
        <Show when={props.tool.diff} fallback={<ToolDetails tool={props.tool} output={props.tool.background?.output || result().output} />}>
          {(diff) => <EditDetails diff={diff()} output={result().output} ok={result().status === 'ok'} />}
        </Show>
      </Show>
    </div>
  )
}

/**
 * An expanded edit: its diff, one box; under it what the tool said, unless
 * it is only moka's `[OK] Wrote …` (the line's mark says it already).
 */
function EditDetails(props: { diff: string; output: string; ok: boolean }) {
  const said = () => (props.ok && /^\[OK\]/.test(props.output.trim()) ? '' : props.output.trim())
  return (
    <div class="mt-1 mb-2 ml-6">
      <Diff diff={props.diff} />
      <Show when={said()}>
        <pre class={`mt-1.5 px-1 text-small whitespace-pre-wrap ${props.ok ? 'text-muted' : 'text-failed/90'}`}>{said()}</pre>
      </Show>
    </div>
  )
}

/**
 * An expanded call: what was asked (the command, or the arguments
 * as name and value), then the output, each copyable.
 */
function ToolDetails(props: { tool: Tool; output: string }) {
  const args = () => argumentsOf(props.tool.args)
  const command = () => (props.tool.name === 'bash' ? bashCommand(props.tool.args) : '')
  /** The arguments not already shown as the command. */
  const rest = () => args().filter(([name]) => !(props.tool.name === 'bash' && name === 'command'))

  return (
    <div class="mt-1 mb-2 ml-6 overflow-hidden rounded-box border border-line bg-panel">
      <Show when={command() || rest().length}>
        <div class="group/ask relative flex flex-col gap-1 border-b border-line px-3 py-2.5">
          <Show when={command()}>
            <div class="pr-8 break-all whitespace-pre-wrap text-bright">
              <span class="text-muted select-none">$ </span>
              {command()}
            </div>
          </Show>
          <For each={rest()}>
            {([name, value]) => (
              <div class="flex gap-3 pr-8">
                <span class="shrink-0 text-muted">{name}</span>
                <span class="min-w-0 break-all whitespace-pre-wrap text-text">{value}</span>
              </div>
            )}
          </For>
          <CopyButton
            text={command() || prettyArgs(props.tool.args)}
            label="Copy the call"
            class={`${FLOATING} group-hover/ask:opacity-100`}
          />
        </div>
      </Show>
      <Show
        when={props.output}
        fallback={
          <Show when={props.tool.state === 'done'}>
            <div class="px-3 py-2 font-ui text-small text-muted">No output</div>
          </Show>
        }
      >
        <div class="group/out relative">
          <div class="max-h-80 overflow-auto px-3 py-2.5 text-small leading-relaxed">
            <For each={streams(props.output)}>
              {(stream, index) => (
                <>
                  {/* A label only when it tells something: errors, or more than one stream. */}
                  <Show when={stream.name === 'stderr' || (stream.name && streams(props.output).length > 1)}>
                    <div
                      class={`font-ui text-meta tracking-wide uppercase ${index() ? 'mt-2' : ''} ${stream.name === 'stderr' ? 'text-failed/80' : 'text-muted'}`}
                    >
                      {stream.name}
                    </div>
                  </Show>
                  <pre class="whitespace-pre-wrap text-text/90">{stream.text}</pre>
                </>
              )}
            </For>
          </div>
          <CopyButton text={props.output} label="Copy the output" class={`${FLOATING} group-hover/out:opacity-100`} />
        </div>
      </Show>
    </div>
  )
}

/** A background command's end of line: running and for how long, or how it ended. */
function BackgroundState(props: { background: Background }) {
  const seconds = useSeconds(() => (props.background.ended ? undefined : props.background.started))
  const ended = () => props.background.ended
  const took = () => (ended()?.seconds != null ? ` after ${durationText(ended()!.seconds!)}` : '')
  return (
    <Switch>
      <Match when={!ended()}>
        <LoaderCircle size={13} class="animate-spin text-doing" />
        <span class="text-doing">background · {durationText(seconds())}</span>
      </Match>
      <Match when={ended()?.outcome === 'done' && ended()?.code === 0}>
        <Check size={13} class="text-done" />
        <span class="text-muted">background · exit 0{took()}</span>
      </Match>
      <Match when={ended()?.outcome === 'done'}>
        <X size={13} class="text-failed" />
        <span class="text-failed">background · exit {ended()!.code}{took()}</span>
      </Match>
      <Match when={ended()?.outcome === 'failed'}>
        <X size={13} class="text-failed" />
        <span class="text-failed" title={ended()!.how}>background · failed{took()}</span>
      </Match>
      <Match when={ended()}>
        <span class="text-muted" title={ended()!.how}>background · stopped</span>
      </Match>
    </Switch>
  )
}

/** The arguments as `[name, value]`, strings as they are, the rest as JSON; one `["", args]` when not an object. */
function argumentsOf(args: string): [string, string][] {
  try {
    const parsed: unknown = JSON.parse(args)
    if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
      return Object.entries(parsed).map(([name, value]) => [
        name,
        typeof value === 'string' ? value : JSON.stringify(value),
      ])
    }
  } catch {
    // shown as given
  }
  return args.trim() ? [['', args]] : []
}

/** A copy button over a block's top right corner, shown on hover of its group. */
const FLOATING =
  'absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-ui bg-panel text-muted opacity-0 transition-opacity hover:bg-hover hover:text-bright focus-visible:opacity-100'
