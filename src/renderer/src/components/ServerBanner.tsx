import { ArrowRight, CircleAlert, Plus, RefreshCw, ServerCog, TriangleAlert, X } from 'lucide-solid'
import { createSignal, For, Match, Show, Switch } from 'solid-js'
import type { MokaStatus } from '../../../preload'

/**
 * Over the window's main area, whatever it shows, while moka cannot reach
 * a model: no server, or none answers (an error, `failed`, with why); some
 * server down while others answer: a warning (`attention`) that can be
 * dismissed until it changes. A way to the servers' settings, and to ask
 * again.
 */
export function ServerBanner(props: {
  status: MokaStatus | undefined
  checking: boolean
  onServers: () => void
  onRetry: () => void
}) {
  /** The warning dismissed, for what it said (another failure brings it back). */
  const [dismissed, setDismissed] = createSignal('')
  const down = () => props.status?.servers.filter((server) => !server.reachable) ?? []
  const said = () => down().map((one) => `${one.name}: ${one.error ?? 'no answer'}`).join(' · ')
  const level = (): 'error' | 'warning' | undefined => {
    const status = props.status
    if (!status) return undefined
    if (status.unread || status.failure || !status.servers.length || !status.servers.some((server) => server.reachable)) return 'error'
    if (down().length && dismissed() !== said()) return 'warning'
    return undefined
  }
  const reasons = () => (
    <For each={down()}>
      {(one, index) => (
        <>
          {index() ? <span class="px-1.5 text-muted">·</span> : ''}
          <span class="font-mono text-small text-bright">{one.name}</span> <span class="text-text">{one.error ?? 'no answer'}</span>
        </>
      )}
    </For>
  )
  return (
    <Show when={level()}>
      {(now) => (
        <div
          role={now() === 'error' ? 'alert' : 'status'}
          class={`flex h-9 shrink-0 items-center gap-3 border-b px-4 text-label ${
            now() === 'error' ? 'border-failed/40 bg-failed/10' : 'border-attention/30 bg-attention/5'
          }`}
        >
          <Show when={now() === 'error'} fallback={<TriangleAlert size={14} class="shrink-0 text-attention" />}>
            <CircleAlert size={14} class="shrink-0 text-failed" />
          </Show>
          <span class="min-w-0 flex-1 truncate">
            <Switch>
              <Match when={props.status!.unread}>
                <span class="font-medium text-bright">moka's servers.toml cannot be read.</span>
              </Match>
              <Match when={props.status!.failure}>
                <span class="font-medium text-bright">moka cannot list its servers:</span> <span class="text-text">{props.status!.failure}</span>
              </Match>
              <Match when={!props.status!.servers.length}>
                <span class="font-medium text-bright">No model server yet.</span>{' '}
                <span class="text-text">mokaccino needs one to talk to a model.</span>
              </Match>
              <Match when={now() === 'error'}>
                <span class="font-medium text-bright">No model available.</span>
                <span class="pl-3">{reasons()}</span>
              </Match>
              <Match when={true}>
                {reasons()}
                <span class="pl-2 text-muted">The others work.</span>
              </Match>
            </Switch>
          </span>
          <button
            type="button"
            class="flex h-6 shrink-0 items-center gap-1.5 rounded-ui px-2 text-muted hover:bg-hover hover:text-bright disabled:opacity-50"
            title="Ask the servers again (only for their model lists)"
            disabled={props.checking}
            onClick={() => props.onRetry()}
          >
            <RefreshCw size={12} class={props.checking ? 'animate-spin' : ''} />
            {props.checking ? 'Checking…' : 'Check again'}
          </button>
          {/* Says what it does, and where it goes: the servers' settings. */}
          <button
            type="button"
            class={`flex h-6 shrink-0 items-center gap-1.5 rounded-ui pr-2 pl-2.5 font-medium text-bg hover:brightness-110 ${now() === 'error' ? 'bg-failed' : 'bg-attention'}`}
            title="Open the servers' settings"
            onClick={() => props.onServers()}
          >
            <Show when={props.status!.servers.length} fallback={<Plus size={13} stroke-width={2.5} />}>
              <ServerCog size={13} stroke-width={2.25} />
            </Show>
            {props.status!.servers.length ? 'Configure servers' : 'Add a server'}
            <ArrowRight size={13} stroke-width={2.5} />
          </button>
          <Show when={now() === 'warning'}>
            <button
              type="button"
              class="flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
              title="Dismiss (until it changes)"
              aria-label="Dismiss"
              onClick={() => setDismissed(said())}
            >
              <X size={13} />
            </button>
          </Show>
        </div>
      )}
    </Show>
  )
}
