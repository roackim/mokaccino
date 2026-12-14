/**
 * A sandbox as it runs, and what can be done to it (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-14, "A project runs in a sandbox"): running or stopped (bubblewrap:
 * active or inactive), who uses it, its ports; Start, Stop, Restart. Stopping
 * or restarting what is busy asks first, naming it. A changed sandbox says
 * so: restart when its chats are done, or now (interrupting those working).
 */
import { RefreshCw } from 'lucide-solid'
import { createSignal, For, Show } from 'solid-js'
import type { Project } from '../../../shared'
import { hasContainers, ports, sandboxRun } from '../sandbox-runs'
import { interrupts, type SandboxControl, type SandboxDo } from '../sandbox-control'

export function SandboxControls(props: {
  project: Project
  name: string
  type: string | undefined
  control: SandboxControl
  /** Opens a published port in the browser (this machine's only). */
  onOpenPort?: (address: string) => void
}) {
  const [asking, setAsking] = createSignal<'stop' | 'restart'>()
  const [doing, setDoing] = createSignal<SandboxDo>()
  const use = () => props.control.use(props.project, props.name)
  const active = () => props.control.active(props.project, props.name, props.type)
  const changed = () => props.control.changed(props.project, props.name)
  const waiting = () => props.control.waiting(props.project, props.name)
  const containers = () => hasContainers(props.type)
  const published = () => ports(sandboxRun(props.project, props.name))

  const interrupted = (action: 'stop' | 'restart') => interrupts(use(), action)
  const run = async (action: SandboxDo) => {
    setAsking(undefined)
    setDoing(action)
    await props.control.act(props.project, props.name, props.type, action)
    setDoing(undefined)
  }
  /** Stop or restart: at once when nothing would be interrupted, else asked. */
  const ask = (action: 'stop' | 'restart') => (interrupted(action).length ? setAsking(action) : void run(action))

  const who = () => {
    const now = use()
    const parts = []
    if (now.chats.length) parts.push(`${now.chats.length} ${now.chats.length === 1 ? 'chat' : 'chats'}`)
    if (now.terminals.length) parts.push(`${now.terminals.length} ${now.terminals.length === 1 ? 'terminal' : 'terminals'}`)
    return parts.join(' · ')
  }
  const state = () => {
    if (doing() === 'start') return 'starting…'
    if (doing() === 'stop') return 'stopping…'
    if (doing() === 'restart') return 'restarting…'
    if (containers()) return active() ? 'running' : 'stopped'
    return active() ? 'active' : 'inactive'
  }

  return (
    <div class="flex flex-col gap-1.5 text-small">
      <div class="flex min-h-7 items-center gap-2">
        <span class={`size-2 shrink-0 rounded-full ${active() ? 'bg-done' : 'border border-muted'}`} aria-hidden="true" />
        <span class={`min-w-0 flex-1 truncate ${active() ? 'text-text' : 'text-muted'}`}>{state()}</span>
        <span class="flex shrink-0 gap-1">
          <Show
            when={active()}
            fallback={
              <button type="button" class="button h-7" disabled={!!doing()} onClick={() => void run('start')}>
                Start
              </button>
            }
          >
            <button type="button" class="button h-7" disabled={!!doing()} onClick={() => ask('restart')}>
              Restart
            </button>
            <button type="button" class="button h-7" disabled={!!doing()} onClick={() => ask('stop')}>
              Stop
            </button>
          </Show>
        </span>
      </div>
      <Show when={who() || published().length}>
        <div class="flex flex-wrap items-center gap-x-2 pl-4">
          <Show when={who()}>
            <span class="text-muted">{who()}</span>
          </Show>
          <For each={published()}>
            {(address) => (
              <Show when={props.onOpenPort} fallback={<span class="font-mono text-meta text-muted">{address}</span>}>
                <button
                  type="button"
                  class="font-mono text-meta text-accent hover:underline"
                  title={`Open http://${address}`}
                  onClick={() => props.onOpenPort!(address)}
                >
                  {address}
                </button>
              </Show>
            )}
          </For>
        </div>
      </Show>
      <Show when={asking()}>
        {(action) => (
          <div role="alert" class="flex flex-wrap items-center gap-2 rounded-ui border border-attention/40 px-2 py-1">
            <span class="min-w-0 flex-1 text-attention">Interrupts {interrupted(action()).join(', ')}</span>
            <button type="button" class="button-attention h-7" onClick={() => void run(action())}>
              {action() === 'stop' ? 'Stop anyway' : 'Restart anyway'}
            </button>
            <button type="button" class="button h-7" onClick={() => setAsking(undefined)}>
              Cancel
            </button>
          </div>
        )}
      </Show>
      <Show when={changed() && !doing() && !asking()}>
        <div role="status" class="flex flex-wrap items-center gap-2 text-attention">
          <RefreshCw size={12} class="shrink-0" />
          <Show
            when={!waiting()}
            fallback={
              <>
                <span class="min-w-0 flex-1">Restarts once its chats are done</span>
                <button type="button" class="button h-7" onClick={() => props.control.cancelWaiting(props.project, props.name)}>
                  Cancel
                </button>
              </>
            }
          >
            <span class="min-w-0 flex-1">Changed</span>
            <Show when={use().working.length}>
              <button
                type="button"
                class="button h-7"
                onClick={() => props.control.restartWhenIdle(props.project, props.name, props.type)}
              >
                When idle
              </button>
            </Show>
            <button type="button" class="button h-7" onClick={() => ask('restart')}>
              Restart now
            </button>
          </Show>
        </div>
      </Show>
    </div>
  )
}
