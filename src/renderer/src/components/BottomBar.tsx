import { ChevronUp } from 'lucide-solid'
import { createSignal, Index, onCleanup, Show, type JSX } from 'solid-js'
import type { ModelChoice, NamedChoice, SessionInfo, Settings } from '../../../core/events'
import { short } from '../format'

export type Change = Partial<Record<keyof Settings, string | null>>

export interface BottomBarProps {
  session: SessionInfo
  /** The lists moka gave, undefined while loading. */
  models?: ModelChoice[]
  roles?: NamedChoice[]
  sandboxes?: NamedChoice[]
  /** Why a list is incomplete (a server down). */
  error?: string
  /** Tokens in the context after the last reply, when known. */
  context: number | null
  /** A turn runs: every picker is disabled (settings change between turns). */
  busy: boolean
  onOpen: () => void
  onChange: (change: Change) => void
}

/** The session's settings: model:effort, mode, ctx, sandbox. Each opens its picker upward. */
export function BottomBar(props: BottomBarProps) {
  const settings = () => props.session.settings
  const model = () =>
    props.models?.find((item) => item.server === settings().server && item.name === settings().model) ??
    (settings().model ? undefined : props.models?.find((item) => item.default))
  const efforts = () => model()?.efforts ?? []
  const role = () => settings().role ?? props.roles?.find((item) => item.default)?.name
  const sandbox = () =>
    settings().sandbox === null ? null : (settings().sandbox ?? props.sandboxes?.find((item) => item.default)?.name ?? null)
  const disabled = () => props.busy

  return (
    <div class="flex h-7 items-center gap-1 border-t border-line bg-panel px-3 font-mono text-[12px] text-muted">
      <Picker
        label="Model"
        disabled={disabled()}
        onOpen={props.onOpen}
        value={settings().model ?? model()?.name ?? 'model'}
        options={(props.models ?? []).map((item) => ({
          key: `${item.server}\u0000${item.name}`,
          label: item.name,
          group: item.server,
          detail: item.context_window ? `${short(item.context_window)} ctx` : undefined,
          selected: item.server === settings().server && item.name === settings().model,
        }))}
        empty={props.models ? 'No models' : 'Loading…'}
        error={props.error}
        onPick={(key) => {
          const [server, name] = key.split('\u0000') as [string, string]
          const next = props.models?.find((item) => item.server === server && item.name === name)
          // An effort the new model does not have goes back to moka's choice.
          const effort = settings().effort && next?.efforts.includes(settings().effort!) ? settings().effort! : null
          props.onChange({ server, model: name, effort })
        }}
      />
      <Show when={efforts().length || settings().effort}>
        <span>:</span>
        <Picker
          label="Effort"
          disabled={disabled()}
          value={settings().effort ?? 'default'}
          options={[
            { key: '', label: 'default', detail: "moka's choice", selected: !settings().effort },
            ...efforts().map((effort) => ({ key: effort, label: effort, selected: effort === settings().effort })),
          ]}
          onPick={(key) => props.onChange({ effort: key || null })}
        />
      </Show>
      <Separator />
      <Picker
        label="Mode"
        disabled={disabled()}
        onOpen={props.onOpen}
        value={role() ?? 'mode'}
        options={(props.roles ?? []).map((item) => ({
          key: item.name,
          label: item.name,
          detail: item.description ?? undefined,
          selected: item.name === role(),
        }))}
        empty={props.roles ? 'No modes' : 'Loading…'}
        onPick={(key) => props.onChange({ role: key })}
      />
      <Separator />
      <Context used={props.context} window={model()?.context_window ?? null} />
      <Separator />
      <Picker
        label="Sandbox"
        disabled={disabled()}
        onOpen={props.onOpen}
        value={sandbox() ?? 'no sandbox'}
        options={[
          { key: '', label: 'no sandbox', detail: 'tools run on this machine', selected: sandbox() === null },
          ...(props.sandboxes ?? []).map((item) => ({
            key: item.name,
            label: item.name,
            detail: item.description ?? undefined,
            selected: item.name === sandbox(),
          })),
        ]}
        onPick={(key) => props.onChange({ sandbox: key || null })}
      />
      <Show when={props.busy}>
        <span class="ml-auto font-ui">settings change between turns</span>
      </Show>
    </div>
  )
}

function Separator() {
  return <span class="px-1 text-line">│</span>
}

/** `ctx 12.3k/32k` and a thin bar; the bar turns `attention` past 80 %. */
function Context(props: { used: number | null; window: number | null }) {
  const share = () => (props.used !== null && props.window ? Math.min(1, props.used / props.window) : null)
  return (
    <span
      class="flex items-center gap-1.5 px-1"
      title={props.used === null ? 'Known after the next reply' : `${props.used} tokens in the context`}
    >
      ctx {props.used === null ? '–' : short(props.used)}
      <Show when={props.window}>/{short(props.window!)}</Show>
      <Show when={share() !== null}>
        <span class="h-1 w-12 overflow-hidden rounded-full bg-line">
          <span
            class={`block h-full ${share()! > 0.8 ? 'bg-attention' : 'bg-muted'}`}
            ref={(element) => element.style.setProperty('width', `${share()! * 100}%`)}
          />
        </span>
      </Show>
    </span>
  )
}

interface Option {
  key: string
  label: string
  group?: string
  detail?: string
  selected: boolean
}

/** A bar item: shows its value, opens a list upward; arrows, Enter and Esc work in it. */
function Picker(props: {
  label: string
  value: string
  options: Option[]
  disabled: boolean
  empty?: string
  error?: string
  onOpen?: () => void
  onPick: (key: string) => void
}) {
  const [open, setOpen] = createSignal(false)
  let root!: HTMLDivElement
  let list: HTMLDivElement | undefined

  const show = () => {
    if (props.disabled) return
    props.onOpen?.()
    setOpen(true)
    queueMicrotask(() =>
      (list?.querySelector<HTMLElement>('[aria-selected="true"]') ?? list?.querySelector<HTMLElement>('button'))?.focus(),
    )
  }
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) root.querySelector<HTMLElement>('button')?.focus()
  }
  const outside = (event: MouseEvent) => open() && !root.contains(event.target as Node) && close(false)
  document.addEventListener('mousedown', outside)
  onCleanup(() => document.removeEventListener('mousedown', outside))

  const move = (event: KeyboardEvent) => {
    const buttons = [...(list?.querySelectorAll<HTMLElement>('button') ?? [])]
    const at = buttons.indexOf(document.activeElement as HTMLElement)
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const step = event.key === 'ArrowDown' ? 1 : -1
      buttons[(at + step + buttons.length) % buttons.length]?.focus()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  const groups = () => {
    const found: { name?: string; options: Option[] }[] = []
    for (const option of props.options) {
      const last = found.at(-1)
      if (last && last.name === option.group) last.options.push(option)
      else found.push({ name: option.group, options: [option] })
    }
    return found
  }

  return (
    <div
      ref={root}
      class="relative"
      onKeyDown={(event) => open() && move(event)}
      // Focus gone elsewhere (Tab, a click on the input) closes; gone nowhere (a window switch) does not.
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null
        if (open() && to && !root.contains(to)) close(false)
      }}
    >
      <button
        type="button"
        class="flex h-6 items-center gap-1 rounded-ui px-1.5 enabled:hover:bg-raised enabled:hover:text-text disabled:opacity-60"
        title={props.disabled ? `${props.label}: settings change between turns` : props.label}
        aria-label={`${props.label}: ${props.value}`}
        aria-haspopup="listbox"
        aria-expanded={open()}
        disabled={props.disabled}
        onClick={() => (open() ? close() : show())}
      >
        <span class={props.value.startsWith('no ') ? '' : 'text-text'}>{props.value}</span>
        <ChevronUp size={12} />
      </button>
      <Show when={open()}>
        <div
          ref={list}
          role="listbox"
          aria-label={props.label}
          class="absolute bottom-full left-0 z-10 mb-1 max-h-[50vh] min-w-56 overflow-y-auto rounded-ui border border-line bg-raised py-1 font-ui text-[13px] text-text shadow-lg"
        >
          <Show when={props.error}>
            <div class="px-3 py-1 text-[12px] text-failed">{props.error}</div>
          </Show>
          <Show when={props.options.length} fallback={<div class="px-3 py-1 text-muted">{props.empty}</div>}>
            {/* Index: a refreshed list updates its rows in place, keeping the focus. */}
            <Index each={groups()}>
              {(group) => (
                <>
                  <Show when={group().name}>
                    <div class="px-3 pt-1.5 pb-0.5 text-[11px] text-muted uppercase">{group().name}</div>
                  </Show>
                  <Index each={group().options}>
                    {(option) => (
                      <Row option={option()} onPick={() => (close(), option().selected || props.onPick(option().key))} />
                    )}
                  </Index>
                </>
              )}
            </Index>
          </Show>
        </div>
      </Show>
    </div>
  )
}

function Row(props: { option: Option; onPick: () => void }): JSX.Element {
  return (
    <button
      type="button"
      role="option"
      aria-selected={props.option.selected}
      class="flex w-full items-baseline gap-3 px-3 py-1 text-left hover:bg-line focus:bg-line focus:outline-none"
      onClick={() => props.onPick()}
    >
      <span class={props.option.selected ? 'text-accent' : ''}>{props.option.label}</span>
      <Show when={props.option.detail}>
        <span class="ml-auto truncate pl-2 text-[12px] text-muted">{props.option.detail}</span>
      </Show>
    </button>
  )
}
