import { Check, RefreshCw, Shield, Trash2, TriangleAlert } from 'lucide-solid'
import { For, Show } from 'solid-js'
import type { SandboxChange, SessionInfo } from '../../../core/events'

/**
 * The end of a sandbox setup session: each sandbox its turns made or changed.
 * Ready: "Use it" in the session it came from (already its sandbox and
 * running the old one: "Restart it with it"). Not ready: what is wrong, and
 * "Send to the agent" (into the input).
 */
export function SetupCard(props: {
  changes: SandboxChange[]
  /** The session it came from; undefined once deleted. */
  origin?: SessionInfo
  onUse: (name: string) => void
  onSend: (text: string) => void
}) {
  return (
    <div class="mx-auto flex max-w-[860px] flex-col gap-2 px-6 pb-6">
      <For each={props.changes}>{(change) => <Row change={change} {...props} />}</For>
    </div>
  )
}

function Row(props: {
  change: SandboxChange
  origin?: SessionInfo
  onUse: (name: string) => void
  onSend: (text: string) => void
}) {
  const unbuilt = () => props.change.built === false
  const ready = () => !props.change.removed && !props.change.problems.length && !unbuilt()
  const inUse = () => props.origin?.settings.sandbox === props.change.name
  const busy = () => ['starting', 'running', 'approval', 'question'].includes(props.origin?.status ?? '')
  const where = () => props.origin?.title || 'New session'
  /** What the agent is told to fix. */
  const report = () =>
    [
      ...(props.change.problems.length
        ? [`moka finds problems in the sandbox ${props.change.name}:`, ...props.change.problems.map((line) => `- ${line}`)]
        : []),
      ...(unbuilt() ? [`The image of the sandbox ${props.change.name} is not built.`] : []),
      'Fix it, please.',
    ].join('\n')

  return (
    <div class="flex items-start gap-3 rounded-box border border-line px-3.5 py-2.5 text-label" role="status">
      <span class="flex h-5 shrink-0 items-center">
        <Show
          when={!props.change.removed}
          fallback={<Trash2 size={14} class="text-muted" />}
        >
          <Show when={ready()} fallback={<TriangleAlert size={14} class="text-attention" />}>
            <Shield size={14} class="text-done" />
          </Show>
        </Show>
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-0.5">
        <div class="flex h-5 items-center gap-1.5 text-text">
          <span>Sandbox</span>
          <span class="font-mono text-bright">{props.change.name}</span>
          <span class="text-muted">
            {props.change.removed ? 'removed' : ready() ? 'ready' : unbuilt() && !props.change.problems.length ? 'image not built' : 'has problems'}
          </span>
          <Show when={props.change.type}>
            <span class="text-muted">· {props.change.type}</span>
          </Show>
          <Show when={props.change.host && props.change.host !== 'local'}>
            <span class="text-muted">
              · on <span class="font-mono">{props.change.host}</span>
            </span>
          </Show>
        </div>
        <Show when={props.change.description}>
          <div class="text-muted">{props.change.description}</div>
        </Show>
        <For each={props.change.problems}>{(problem) => <div class="font-mono text-small text-attention">{problem}</div>}</For>
      </div>
      <Show when={!props.change.removed}>
        <Show
          when={ready()}
          fallback={
            <button type="button" class="button h-7 shrink-0" onClick={() => props.onSend(report())}>
              Send to the agent
            </button>
          }
        >
          <Show
            when={props.origin}
            fallback={<span class="flex h-7 items-center text-muted">Pick it in a session's sandbox picker</span>}
          >
            <Show
              when={!inUse()}
              fallback={
                <Show
                  when={props.origin?.stale}
                  fallback={
                    <span class="flex h-7 shrink-0 items-center gap-1.5 text-muted">
                      <Check size={13} class="text-done" />
                      In use in “{where()}”
                    </span>
                  }
                >
                  {/* Its sandbox changed under it: a restart applies the change. */}
                  <button
                    type="button"
                    class="button-primary h-7 max-w-72 shrink-0"
                    disabled={busy()}
                    title={busy() ? 'After its turn' : `“${where()}” runs the old sandbox: restart it with this one, and go back to it`}
                    onClick={() => props.onUse(props.change.name)}
                  >
                    <RefreshCw size={13} />
                    <span class="truncate">Restart “{where()}” with it</span>
                  </button>
                </Show>
              }
            >
              <button
                type="button"
                class="button-primary h-7 max-w-72 shrink-0"
                disabled={busy()}
                title={busy() ? 'After its turn' : `Run “${where()}” in this sandbox, and go back to it`}
                onClick={() => props.onUse(props.change.name)}
              >
                <span class="truncate">Use it in “{where()}”</span>
              </button>
            </Show>
          </Show>
        </Show>
      </Show>
    </div>
  )
}
