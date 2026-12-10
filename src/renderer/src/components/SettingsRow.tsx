import { Bot, Check, ChevronDown, Gauge, Pencil, Plus, Shield, ShieldOff, Shrink, SlidersHorizontal, UserRoundCog, Wrench } from 'lucide-solid'
import { createRenderEffect, createSignal, Index, onCleanup, Show, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import type { ModelChoice, NamedChoice, SessionInfo, Settings } from '../../../core/events'
import { short } from '../format'

export type Change = Partial<Record<keyof Settings, string | null>>

export interface SettingsRowProps {
  session: SessionInfo
  /** The lists moka gave, undefined while loading. */
  models?: ModelChoice[]
  roles?: NamedChoice[]
  sandboxes?: NamedChoice[]
  /** Why a list is incomplete (a server down). */
  error?: string
  /** Tokens in the context after the last reply, when known. */
  context: number | null
  /** `context` is an estimate (a past conversation, before its first reply). */
  estimated: boolean
  /** A turn runs: every picker is disabled (settings change between turns). */
  busy: boolean
  onOpen: () => void
  onChange: (change: Change) => void
  /** Opens a sandbox setup session: to change `sandbox`, else to make a new one. */
  onSetup?: (sandbox?: string) => void
  /** Opens Settings › Sandboxes. */
  onManage?: () => void
  /** Compacts the conversation now (between turns). */
  onCompact?: () => void
}

/** The sandbox picker's setup rows: their keys can be no sandbox's name. */
const NEW_SANDBOX = '\u0001new'
const EDIT_SANDBOX = '\u0001edit'
const MANAGE_SANDBOXES = '\u0001manage'

/** The session's model among moka's, or its default one when the session names none. */
export function modelOf(settings: Settings, models: ModelChoice[] | undefined): ModelChoice | undefined {
  return (
    models?.find((item) => item.server === settings.server && item.name === settings.model) ??
    (settings.model ? undefined : models?.find((item) => item.default))
  )
}

/**
 * The session's settings, in the composer under the text: model:effort, mode,
 * sandbox, then ctx on the right. Each opens its picker upward.
 */
export function SettingsRow(props: SettingsRowProps) {
  const settings = () => props.session.settings
  const model = () => modelOf(settings(), props.models)
  const efforts = () => model()?.efforts ?? []
  const role = () => settings().role ?? props.roles?.find((item) => item.default)?.name
  const sandbox = () =>
    settings().sandbox === null ? null : (settings().sandbox ?? props.sandboxes?.find((item) => item.default)?.name ?? null)
  const disabled = () => props.busy

  return (
    <div class="flex min-w-0 flex-1 items-center gap-0.5 text-label text-muted">
      <Context
        used={props.context}
        estimated={props.estimated}
        window={model()?.context_window ?? null}
        busy={props.busy}
        onCompact={props.onCompact}
      />
      <span class="flex-1" />
      <Picker
        label="Model"
        title="Model"
        icon={Bot}
        disabled={disabled()}
        onOpen={props.onOpen}
        value={settings().model ?? model()?.name ?? 'model'}
        options={(props.models ?? []).map((item) => ({
          key: `${item.server}\u0000${item.name}`,
          label: item.name,
          group: item.server,
          detail: item.context_window ? `${short(item.context_window)} ctx` : undefined,
          // moka's default counts as chosen until the session has its own.
          selected: item === model(),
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
        <Picker
          label="Effort"
          title="Reasoning effort"
          icon={Gauge}
          disabled={disabled()}
          value={settings().effort ?? 'default'}
          options={[
            { key: '', label: 'default', description: "moka's choice for the model", selected: !settings().effort },
            ...efforts().map((effort) => ({ key: effort, label: effort, selected: effort === settings().effort })),
          ]}
          onPick={(key) => props.onChange({ effort: key || null })}
        />
      </Show>
      {/* A setup session: its role and sandbox are fixed (mokaccino's setup role, on the host). */}
      <Show when={props.session.setup}>
        <span class="flex h-7 items-center gap-1 px-2 text-text" title="This session sets up sandboxes: its mode and sandbox are fixed">
          <Wrench size={13} class="shrink-0 text-muted" />
          Sandbox setup
        </span>
        <span class="flex h-7 items-center gap-1 px-2 text-doing" title="It writes moka's config: tools run on this machine, each command and write asked first">
          <ShieldOff size={13} class="shrink-0" />
          no sandbox
        </span>
      </Show>
      <Show when={!props.session.setup}>
        <Picker
          label="Mode"
          title="Mode"
          icon={UserRoundCog}
          disabled={disabled()}
          onOpen={props.onOpen}
          value={role() ?? 'mode'}
          color={props.roles?.find((item) => item.name === role())?.color}
          options={(props.roles ?? []).map((item) => ({
            key: item.name,
            label: item.name,
            description: item.description ?? undefined,
            selected: item.name === role(),
            icon: UserRoundCog,
            color: item.color ?? undefined,
          }))}
          empty={props.roles ? 'No modes' : 'Loading…'}
          onPick={(key) => props.onChange({ role: key })}
        />
        <Picker
          label="Sandbox"
          title="Sandbox"
          icon={sandbox() === null ? ShieldOff : Shield}
          tone={sandbox() === null ? 'text-doing' : 'text-done'}
          disabled={disabled()}
          onOpen={props.onOpen}
          value={sandbox() ?? 'no sandbox'}
          options={[
            {
              key: '',
              label: 'no sandbox',
              description: 'Tools run on this machine, unconfined',
              selected: sandbox() === null,
              icon: ShieldOff,
              tone: 'text-doing',
            },
            ...(props.sandboxes ?? []).map((item) => ({
              key: item.name,
              label: item.name,
              description: item.description ?? 'Tools run inside the sandbox',
              selected: item.name === sandbox(),
              icon: Shield,
              tone: 'text-done',
            })),
            // Set up with the agent, in a session of its own.
            ...(props.onSetup
              ? [
                  { key: NEW_SANDBOX, label: 'New sandbox…', group: 'set up with the agent', selected: false, icon: Plus },
                  ...(sandbox() !== null
                    ? [{ key: EDIT_SANDBOX, label: `Edit “${sandbox()}”…`, group: 'set up with the agent', selected: false, icon: Pencil }]
                    : []),
                ]
              : []),
            ...(props.onManage
              ? [
                  {
                    key: MANAGE_SANDBOXES,
                    label: 'All sandboxes…',
                    description: 'What each one lets the tools see',
                    group: 'settings',
                    selected: false,
                    icon: SlidersHorizontal,
                  },
                ]
              : []),
          ]}
          onPick={(key) => {
            if (key === NEW_SANDBOX) props.onSetup?.()
            else if (key === EDIT_SANDBOX) props.onSetup?.(sandbox()!)
            else if (key === MANAGE_SANDBOXES) props.onManage?.()
            else props.onChange({ sandbox: key || null })
          }}
        />
      </Show>
    </div>
  )
}

/**
 * `ctx 12.3k/32k` and a ring that fills as the context does (`attention`
 * past 80 %). A click opens a panel upward: the count, and Compact now.
 */
function Context(props: {
  used: number | null
  estimated: boolean
  window: number | null
  busy: boolean
  onCompact?: () => void
}) {
  const share = () => (props.used !== null && props.window ? Math.min(1, props.used / props.window) : null)
  const RADIUS = 5.5
  const round = 2 * Math.PI * RADIUS
  const [open, setOpen] = createSignal(false)
  let root!: HTMLDivElement
  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) root.querySelector<HTMLElement>('button')?.focus()
  }
  const outside = (event: MouseEvent) => open() && !root.contains(event.target as Node) && close(false)
  document.addEventListener('mousedown', outside)
  onCleanup(() => document.removeEventListener('mousedown', outside))
  const nothing = () => !props.used
  const why = () => (props.busy ? 'Compacts between turns' : nothing() ? 'Nothing to compact yet' : undefined)
  const count = () =>
    props.used === null
      ? 'Unknown yet'
      : `${props.estimated ? '≈ ' : ''}${props.used.toLocaleString('en')} tokens${props.window ? ` of ${props.window.toLocaleString('en')}` : ''}`

  return (
    <div
      ref={root}
      class="relative shrink-0"
      onKeyDown={(event) => {
        if (open() && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null
        if (open() && to && !root.contains(to)) close(false)
      }}
    >
      <button
        type="button"
        class="flex h-7 items-center gap-1.5 rounded-ui px-2 font-mono text-meta hover:bg-hover hover:text-bright aria-expanded:bg-hover aria-expanded:text-bright"
        title="Context: click to compact"
        aria-label={`Context: ${count()}`}
        aria-haspopup="dialog"
        aria-expanded={open()}
        onClick={() => (open() ? close() : setOpen(true))}
      >
        <svg viewBox="0 0 14 14" class="size-3.5 -rotate-90" aria-hidden="true">
          <circle cx="7" cy="7" r={RADIUS} fill="none" stroke="var(--color-hover)" stroke-width="2" />
          <Show when={share() !== null}>
            <circle
              cx="7"
              cy="7"
              r={RADIUS}
              fill="none"
              stroke={share()! > 0.8 ? 'var(--color-attention)' : 'var(--color-muted)'}
              stroke-width="2"
              stroke-linecap="round"
              stroke-dasharray={`${Math.max(0.5, share()! * round)} ${round}`}
            />
          </Show>
        </svg>
        {props.used === null ? '–' : `${props.estimated ? '≈' : ''}${short(props.used)}`}
        <Show when={props.window}>
          <span class="text-muted/60">/ {short(props.window!)}</span>
        </Show>
      </button>
      <Show when={open()}>
        <div
          role="dialog"
          aria-label="Context"
          class="pop absolute bottom-full left-0 z-10 mb-2 w-80 rounded-box border border-edge bg-panel p-1 text-label text-text shadow-2xl shadow-black"
        >
          <div class="px-2 pt-1 pb-1 text-meta font-medium tracking-wide text-muted uppercase">Context</div>
          <div class="flex items-baseline gap-2 px-2 pb-1">
            <span class="text-bright">{count()}</span>
            <Show when={share() !== null}>
              <span class={`ml-auto font-mono text-meta ${share()! > 0.8 ? 'text-attention' : 'text-muted'}`}>
                {Math.round(share()! * 100)} %
              </span>
            </Show>
          </div>
          <div class="mt-1 border-t border-line pt-1">
            <button
              type="button"
              class="flex h-7 w-full items-center gap-2 rounded-ui px-2 text-left enabled:hover:bg-hover focus:outline-none enabled:focus:bg-hover disabled:opacity-40"
              disabled={!!why() || !props.onCompact}
              title={why()}
              onClick={() => {
                close(false)
                props.onCompact?.()
              }}
            >
              <Shrink size={14} class="shrink-0 text-muted" />
              <span class="text-bright">Compact now</span>
            </button>
          </div>
        </div>
      </Show>
    </div>
  )
}

interface Option {
  key: string
  label: string
  group?: string
  /** Short, on the right (a model's context size). */
  detail?: string
  /** A line under the label (a mode's or a sandbox's description). */
  description?: string
  selected: boolean
  icon?: (props: { size: number; class: string }) => JSX.Element
  /** A state's color class (a sandbox's tone), for the icon and the name, as in the bar. */
  tone?: string
  /** The choice's own color (a role's), `#rrggbb`, for the icon and the name, as in the bar. */
  color?: string
}

/** A bar item: shows its value, opens a list upward; arrows, Enter and Esc work in it. */
function Picker(props: {
  label: string
  /** The list's heading. */
  title: string
  icon: (props: { size: number; class: string }) => JSX.Element
  /** A color for the icon and the value, when the value is a state (the sandbox). */
  tone?: string
  /** The value's own color (a role's), `#rrggbb`: its icon and label. */
  color?: string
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
      class="relative min-w-0"
      onKeyDown={(event) => open() && move(event)}
      // Focus gone elsewhere (Tab, a click on the input) closes; gone nowhere (a window switch) does not.
      onFocusOut={(event) => {
        const to = event.relatedTarget as Node | null
        if (open() && to && !root.contains(to)) close(false)
      }}
    >
      <button
        type="button"
        class="flex h-7 max-w-full min-w-0 items-center gap-1 rounded-ui px-2 text-text enabled:hover:bg-hover enabled:hover:text-bright disabled:opacity-40 aria-expanded:bg-hover aria-expanded:text-bright"
        title={props.disabled ? `${props.label}: settings change between turns` : props.label}
        aria-label={`${props.label}: ${props.value}`}
        aria-haspopup="listbox"
        aria-expanded={open()}
        disabled={props.disabled}
        onClick={() => (open() ? close() : show())}
      >
        {/* A role's color goes to its icon too, as a sandbox's tone does. */}
        <span class="flex shrink-0" ref={(element) => paint(element, 'color', () => props.color)}>
          <Dynamic component={props.icon} size={13} class={props.color ? '' : (props.tone ?? 'text-muted')} />
        </span>
        <span class={`truncate ${props.tone ?? ''}`} ref={(element) => paint(element, 'color', () => props.color)}>
          {props.value}
        </span>
        <ChevronDown size={12} class="shrink-0 text-muted" />
      </button>
      <Show when={open()}>
        <div
          ref={list}
          role="listbox"
          aria-label={props.label}
          class="pop absolute right-0 bottom-full z-10 mb-2 max-h-[60vh] w-96 overflow-y-auto rounded-box border border-edge bg-panel p-1 text-label text-text shadow-2xl shadow-black"
        >
          <div class="flex items-baseline px-2 pt-1 pb-1 text-meta font-medium tracking-wide text-muted uppercase">
            {props.title}
          </div>
          <Show when={props.error}>
            <div class="px-2.5 py-1.5 text-small text-failed">{props.error}</div>
          </Show>
          <Show when={props.options.length} fallback={<div class="px-2.5 py-1.5 text-muted">{props.empty}</div>}>
            {/* Index: a refreshed list updates its rows in place, keeping the focus. */}
            <Index each={groups()}>
              {(group, index) => (
                <>
                  <Show when={group().name}>
                    <div
                      class={`px-2 pb-0.5 font-mono text-meta text-muted ${index ? 'mt-1 border-t border-line pt-1.5' : ''}`}
                    >
                      {group().name}
                    </div>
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
      title={props.option.description ?? undefined}
      class="flex h-7 w-full items-center gap-2 rounded-ui px-2 text-left hover:bg-hover focus:bg-hover focus:outline-none"
      onClick={() => props.onPick()}
    >
      {/* The current choice: a check, in a slot every row keeps so the names align. */}
      <span class="flex w-3.5 shrink-0 justify-center">
        <Show when={props.option.selected}>
          <Check size={14} class="text-accent" />
        </Show>
      </span>
      {/* A role's or a sandbox's color on its icon and name, as the bar shows it; else muted icon, white name. */}
      <Show when={props.option.icon}>
        {(icon) => (
          <span class="flex shrink-0" ref={(element) => paint(element, 'color', () => props.option.color)}>
            <Dynamic component={icon()} size={14} class={props.option.color ? '' : (props.option.tone ?? 'text-muted')} />
          </span>
        )}
      </Show>
      {/* One line: the name (the current one in medium weight), then its description (whole on hover). */}
      <span
        class={`max-w-[65%] shrink-0 truncate whitespace-nowrap ${props.option.selected ? 'font-medium' : ''} ${props.option.color ? '' : (props.option.tone ?? 'text-bright')}`}
        ref={(element) => paint(element, 'color', () => props.option.color)}
      >
        {props.option.label}
      </span>
      <span class="min-w-0 flex-1 truncate text-small text-muted">{props.option.description}</span>
      <Show when={props.option.detail}>
        <span class="shrink-0 pl-2 font-mono text-meta text-muted">{props.option.detail}</span>
      </Show>
    </button>
  )
}

/** Sets one style property from `value` while the element lives (the CSP allows no style attribute); none: unset. */
export function paint(element: HTMLElement, property: string, value: () => string | undefined): void {
  createRenderEffect(() => {
    const color = value()
    if (color) element.style.setProperty(property, color)
    else element.style.removeProperty(property)
  })
}

