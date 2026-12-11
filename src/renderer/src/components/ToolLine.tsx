import {
  Check,
  Copy,
  FilePen,
  FilePlus,
  FileText,
  LoaderCircle,
  MessageCircleQuestion,
  SquareTerminal,
  Wrench,
  X,
} from 'lucide-solid'
import { createSignal, For, Match, Show, Switch, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { callSummary, prettyArgs, resultStatus, streams } from '../tools'
import type { Tool } from '../transcript'
import { useActions } from './Actions'
import { Diff } from './Diff'
import { showImage } from './Lightbox'
import { api } from '../api'

const ICONS: Record<string, (props: { size: number; class: string }) => JSX.Element> = {
  bash: SquareTerminal,
  read: FileText,
  write: FilePlus,
  edit: FilePen,
  ask: MessageCircleQuestion,
}

/** The tool's icon (a wrench for any other, MCP tools included). */
export function ToolIcon(props: { name: string; class?: string }) {
  return <Dynamic component={ICONS[props.name] ?? Wrench} size={14} class={`shrink-0 ${props.class ?? ''}`} />
}

/**
 * `▣ bash pytest -x ✗ exit 1`: the tool colored by its state, what it does
 * muted, how it ended as a small mark. Expands to the arguments and the output; an edit
 * shows its diff inline, open once it is decided.
 */
export function ToolLine(props: { tool: Tool }) {
  const [closed, setClosed] = createSignal<boolean>()
  // While it waits, its diff is in the approval panel: no need to show it twice.
  const open = () => !(closed() ?? (!props.tool.diff || props.tool.state === 'waiting'))
  const setOpen = (value: boolean) => setClosed(!value)
  const result = () =>
    props.tool.outcome ? resultStatus(props.tool.outcome, props.tool.output) : { status: '', output: props.tool.output }
  const failed = () => {
    const status = result().status
    if (status === 'exit 0') return ''
    return status.startsWith('exit ') ? status : status === 'error' ? 'failed' : ''
  }

  /** moka's rule: doing is orange, done ok green, done not ok red; queued (not started yet) is muted. */
  const tone = () => {
    if (props.tool.state === 'draft' || props.tool.state === 'called') return 'text-muted'
    if (props.tool.state !== 'done') return 'text-doing'
    if (failed()) return 'text-failed'
    if (['denied', 'stopped', 'cancelled'].includes(result().status)) return 'text-muted'
    return 'text-done'
  }

  const actions = useActions()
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

  return (
    <div class="trail font-mono text-trail">
      <button
        type="button"
        class="-mx-1.5 flex w-[calc(100%+0.75rem)] min-w-0 items-center gap-2 rounded-ui px-1.5 py-1 text-left hover:bg-raised"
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
        <span class="ml-auto flex shrink-0 items-center gap-1 pl-2 font-ui text-small">
          <Switch>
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
      <Show when={props.tool.image}>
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
        <ToolDetails tool={props.tool} output={result().output} />
      </Show>
    </div>
  )
}

/**
 * An expanded call: what was asked (the command, the diff, or the arguments
 * as name and value), then the output, each copyable.
 */
function ToolDetails(props: { tool: Tool; output: string }) {
  const args = () => argumentsOf(props.tool.args)
  const command = () => (props.tool.name === 'bash' ? callSummary('bash', props.tool.args) : '')
  /** The arguments not already shown as the command. */
  const rest = () => args().filter(([name]) => !(props.tool.name === 'bash' && name === 'command'))

  return (
    <div class="mt-1 mb-2 ml-6 overflow-hidden rounded-box border border-line bg-panel">
      <Show when={props.tool.diff}>
        <div class="p-2">
          <Diff diff={props.tool.diff} />
        </div>
      </Show>
      <Show when={!props.tool.diff && (command() || rest().length)}>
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
            group="group-hover/ask:opacity-100"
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
          <CopyButton text={props.output} label="Copy the output" group="group-hover/out:opacity-100" />
        </div>
      </Show>
    </div>
  )
}

/** The trail beside expanded details: a click folds them. */
export function Fold(props: { onFold: () => void }) {
  return <button type="button" class="trail-fold" title="Collapse" aria-label="Collapse" onClick={() => props.onFold()} />
}

/** Copies `text`; a check for a moment once done. Shown on hover of its group. */
function CopyButton(props: { text: string; label: string; group: string }) {
  const [copied, setCopied] = createSignal(false)
  return (
    <button
      type="button"
      title={props.label}
      aria-label={props.label}
      class={`absolute top-1.5 right-1.5 flex size-6 items-center justify-center rounded-ui bg-panel text-muted opacity-0 transition-opacity hover:bg-hover hover:text-bright focus-visible:opacity-100 ${props.group}`}
      onClick={() => {
        void api.copy(props.text)
        setCopied(true)
        setTimeout(() => setCopied(false), 1200)
      }}
    >
      <Show when={copied()} fallback={<Copy size={13} />}>
        <Check size={13} class="text-done" />
      </Show>
    </button>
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
