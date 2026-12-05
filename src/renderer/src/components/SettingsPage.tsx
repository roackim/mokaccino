import { Check, CornerDownLeft, Play, Plus, RotateCcw } from 'lucide-solid'
import { createRenderEffect, createSignal, For, Show, type JSX } from 'solid-js'
import { accentColor, ACCENTS, TONES, type Accent, type Attention, type Prefs, type Tone } from '../../../core/events'
import { preview, TONE_NAMES } from '../chime'

const CALLS: { why: Attention; label: string; description: string }[] = [
  { why: 'approval', label: 'Waiting for your approval', description: 'A tool call needs a yes or no' },
  { why: 'question', label: 'Waiting for your answer', description: 'The agent asked you something' },
  { why: 'done', label: 'Done', description: 'A turn ended' },
  { why: 'failed', label: 'Failed', description: 'A turn failed, or moka stopped' },
]

/**
 * mokaccino's own settings, applied at once and kept in `settings.json`.
 * moka's settings (servers, models, modes) stay in moka's config.
 */
export function SettingsPage(props: { prefs: Prefs; onChange: (change: Partial<Prefs>) => void }) {
  const set = (change: Partial<Prefs>) => props.onChange(change)
  const calling = () => props.prefs.notifications || props.prefs.sound
  /** The volume while the slider is dragged (saved when let go). */
  const [dragged, setDragged] = createSignal<number>()
  const volume = () => dragged() ?? props.prefs.volume

  return (
    <div class="flex-1 overflow-y-auto">
      <div class="mx-auto flex max-w-[640px] flex-col gap-8 px-6 pt-12 pb-16">
        <div>
          <h1 class="text-[22px] font-semibold text-bright">Settings</h1>
          <p class="mt-1 text-[13px] text-muted">
            mokaccino's own, saved as you change them. Models, modes and sandboxes are moka's: pick them under the
            input.
          </p>
        </div>

        <Section title="Notifications" note="Only for sessions you are not looking at.">
          <Row label="Desktop notifications" description="A notification for each call; a click opens the session">
            <Toggle on={props.prefs.notifications} label="Desktop notifications" onChange={(on) => set({ notifications: on })} />
          </Row>
          <Row label="Sound" description="A short tone with each call">
            <Toggle on={props.prefs.sound} label="Sound" onChange={(on) => set({ sound: on })} />
          </Row>
          <Row label="Volume" dim={!props.prefs.sound}>
            <input
              type="range"
              min="0"
              max="100"
              step="5"
              aria-label="Volume"
              class="w-36 accent-accent"
              disabled={!props.prefs.sound}
              value={props.prefs.volume}
              onInput={(event) => setDragged(Number(event.currentTarget.value))}
              onChange={(event) => {
                set({ volume: Number(event.currentTarget.value) })
                setDragged(undefined)
              }}
            />
            <span class="w-9 text-right font-mono text-[12px] text-muted">{volume()}%</span>
          </Row>
          <div class="px-4 pt-3 pb-1 text-[11px] font-medium tracking-wide text-muted uppercase">Call me when</div>
          <For each={CALLS}>
            {(call) => (
              <Row label={call.label} description={call.description} dim={!calling()}>
                <Show when={props.prefs.sound}>
                  <select
                    class="field h-7 py-0 text-[12.5px] text-text"
                    aria-label={`Sound for ${call.label}`}
                    value={props.prefs.sounds[call.why]}
                    onChange={(event) => {
                      const tone = event.currentTarget.value as Tone
                      set({ sounds: { [call.why]: tone } as Prefs['sounds'] })
                      preview(tone, props.prefs.volume)
                    }}
                  >
                    <For each={TONES}>{(tone) => <option value={tone}>{TONE_NAMES[tone]}</option>}</For>
                  </select>
                  <button
                    type="button"
                    class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright disabled:opacity-40"
                    title="Play it"
                    aria-label={`Play the sound for ${call.label}`}
                    disabled={props.prefs.sounds[call.why] === 'none'}
                    onClick={() => preview(props.prefs.sounds[call.why], props.prefs.volume)}
                  >
                    <Play size={13} />
                  </button>
                </Show>
                <Toggle
                  on={props.prefs.notify[call.why]}
                  label={call.label}
                  onChange={(on) => set({ notify: { [call.why]: on } as Prefs['notify'] })}
                />
              </Row>
            )}
          </For>
        </Section>

        <Section title="Appearance">
          <Accents prefs={props.prefs} onChange={set} />
        </Section>

        <Section title="Input">
          <Row
            label="Send / new line"
            description={
              {
                enter: 'The usual: Shift+Enter starts a new line',
                'alt-enter': 'Shift+Enter starts a new line too',
                'ctrl-enter': 'For long messages: Enter starts a new line',
              }[props.prefs.send]
            }
          >
            <Segmented
              label="Send / new line"
              value={props.prefs.send}
              options={[
                { value: 'enter', label: 'Enter / Shift+Enter' },
                { value: 'alt-enter', label: 'Enter / Alt+Enter' },
                { value: 'ctrl-enter', label: 'Ctrl+Enter / Enter' },
              ]}
              onChange={(send) => set({ send: send as Prefs['send'] })}
            />
          </Row>
        </Section>

        <Section title="Sidebar and home">
          <Row label="Sessions per project" description="Shown in the sidebar before “more…”">
            <Stepper value={props.prefs.sidebarSessions} min={1} max={50} label="Sessions per project" onChange={(n) => set({ sidebarSessions: n })} />
          </Row>
          <Row label="Recent sessions" description="On the home page (0: none)">
            <Stepper value={props.prefs.recentSessions} min={0} max={20} label="Recent sessions" onChange={(n) => set({ recentSessions: n })} />
          </Row>
        </Section>
      </div>
    </div>
  )
}

function Section(props: { title: string; note?: string; children: JSX.Element }) {
  return (
    <section>
      <div class="mb-2 flex items-baseline gap-2 px-1">
        <h2 class="text-[13px] font-medium text-bright">{props.title}</h2>
        <Show when={props.note}>
          <span class="text-[12px] text-muted">{props.note}</span>
        </Show>
      </div>
      <div class="flex flex-col rounded-box border border-line bg-panel py-1">{props.children}</div>
    </section>
  )
}

function Row(props: { label: string; description?: string; dim?: boolean; children: JSX.Element }) {
  return (
    <div class={`flex min-h-12 items-center gap-3 px-4 py-2 transition-opacity ${props.dim ? 'opacity-50' : ''}`}>
      <div class="flex min-w-0 flex-1 flex-col">
        <span class="text-[13.5px] text-text">{props.label}</span>
        <Show when={props.description}>
          <span class="text-[12px] text-muted">{props.description}</span>
        </Show>
      </div>
      <div class="flex shrink-0 items-center gap-2">{props.children}</div>
    </div>
  )
}

function Toggle(props: { on: boolean; label: string; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-label={props.label}
      class={`relative h-5 w-9 shrink-0 rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${props.on ? 'bg-accent' : 'bg-hover hover:bg-edge'}`}
      onClick={() => props.onChange(!props.on)}
    >
      <span
        class={`absolute top-0.5 left-0.5 size-4 rounded-full transition-transform ${props.on ? 'translate-x-4 bg-bg' : 'bg-muted'}`}
      />
    </button>
  )
}

function Segmented(props: {
  label: string
  value: string
  options: { value: string; label: string }[]
  onChange: (value: string) => void
}) {
  return (
    <div role="radiogroup" aria-label={props.label} class="flex rounded-ui border border-line bg-bg p-0.5">
      <For each={props.options}>
        {(option) => (
          <button
            type="button"
            role="radio"
            aria-checked={option.value === props.value}
            class="h-6 rounded-[4px] px-2.5 text-[12.5px] text-muted hover:text-bright aria-checked:bg-hover aria-checked:text-bright"
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        )}
      </For>
    </div>
  )
}

function Stepper(props: { value: number; min: number; max: number; label: string; onChange: (value: number) => void }) {
  const step = (by: number) => props.onChange(Math.min(props.max, Math.max(props.min, props.value + by)))
  return (
    <div class="flex items-center rounded-ui border border-line bg-bg" role="group" aria-label={props.label}>
      <button
        type="button"
        class="h-7 w-7 text-muted hover:text-bright disabled:opacity-40"
        aria-label="Fewer"
        disabled={props.value <= props.min}
        onClick={() => step(-1)}
      >
        −
      </button>
      <span class="w-7 text-center font-mono text-[12.5px] text-bright">{props.value}</span>
      <button
        type="button"
        class="h-7 w-7 text-muted hover:text-bright disabled:opacity-40"
        aria-label="More"
        disabled={props.value >= props.max}
        onClick={() => step(1)}
      >
        +
      </button>
    </div>
  )
}

const ACCENT_NAMES: Record<Accent, string> = {
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  violet: 'Violet',
  pink: 'Pink',
  coffee: 'Coffee',
  custom: 'Your own',
}

/** Shows `color` as the accent everywhere, without saving (while a picker moves). */
function tryAccent(color: string): void {
  document.documentElement.style.setProperty('--color-accent', color)
}

/**
 * The accent: a swatch per color (the last is the user's own), the chosen
 * one's color adjustable (picker or hex, reset to as it came), and a small
 * preview of what the accent colors.
 */
function Accents(props: { prefs: Prefs; onChange: (change: Partial<Prefs>) => void }) {
  const names = Object.keys(ACCENTS) as Accent[]
  const chosen = () => props.prefs.accent
  const color = () => accentColor(props.prefs)
  const adjusted = () => chosen() !== 'custom' && props.prefs.accentColors[chosen()] !== undefined
  const save = (value: string) => props.onChange({ accentColors: { [chosen()]: value.toLowerCase() } })
  const [hex, setHex] = createSignal<string>()

  return (
    <div class="flex flex-col gap-3 px-4 py-3">
      <div class="flex items-center gap-3">
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-[13.5px] text-text">Accent color</span>
          <span class="text-[12px] text-muted">Focus, borders, switches, checks (done stays green)</span>
        </div>
        <div role="radiogroup" aria-label="Accent color" class="flex shrink-0 gap-1.5">
          <For each={names}>
            {(name) => (
              <button
                type="button"
                role="radio"
                aria-checked={chosen() === name}
                aria-label={ACCENT_NAMES[name]}
                title={ACCENT_NAMES[name]}
                class={`flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-panel ${chosen() === name ? 'ring-2 ring-bright' : 'hover:ring-1 hover:ring-edge'} ${name === 'custom' ? 'ml-1.5' : ''}`}
                ref={(element) =>
                  // The CSP allows no style attribute: the color goes in through the CSSOM.
                  createRenderEffect(() => element.style.setProperty('background', accentColor(props.prefs, name)))
                }
                onClick={() => props.onChange({ accent: name })}
              >
                <Show
                  when={chosen() === name}
                  fallback={
                    <Show when={name === 'custom' && props.prefs.accentColors.custom === undefined}>
                      <Plus size={14} class="text-bg" stroke-width={3} />
                    </Show>
                  }
                >
                  <Check size={14} class="text-bg" stroke-width={3} />
                </Show>
              </button>
            )}
          </For>
        </div>
      </div>

      <div class="flex items-center gap-2 pl-0.5">
        <span class="text-[12px] text-muted">{chosen() === 'custom' ? 'Your color' : `Adjust ${ACCENT_NAMES[chosen()].toLowerCase()}`}</span>
        <span class="flex-1" />
        <input
          type="color"
          aria-label="Pick the accent color"
          class="h-7 w-9 cursor-pointer rounded-ui border border-line bg-bg p-0.5"
          value={color()}
          onInput={(event) => tryAccent(event.currentTarget.value)}
          onChange={(event) => save(event.currentTarget.value)}
        />
        <input
          type="text"
          aria-label="Accent color as hex"
          spellcheck={false}
          maxLength={7}
          class={`field h-7 w-22 py-0 font-mono text-[12.5px] ${hex() !== undefined && !/^#[0-9a-f]{6}$/i.test(hex()!) ? 'border-failed!' : ''}`}
          value={hex() ?? color()}
          onInput={(event) => {
            const value = event.currentTarget.value.trim()
            setHex(value)
            if (/^#[0-9a-f]{6}$/i.test(value)) tryAccent(value)
          }}
          onChange={(event) => {
            const value = event.currentTarget.value.trim()
            if (/^#[0-9a-f]{6}$/i.test(value)) save(value)
            else tryAccent(color())
            setHex(undefined)
          }}
        />
        <button
          type="button"
          class="flex h-7 items-center gap-1 rounded-ui px-2 text-[12px] text-muted hover:bg-hover hover:text-bright disabled:invisible"
          title="Back to the color as it came"
          disabled={!adjusted()}
          onClick={() => props.onChange({ accentColors: { [chosen()]: null } as unknown as Prefs['accentColors'] })}
        >
          <RotateCcw size={12} />
          Reset
        </button>
      </div>

      <AccentPreview />
    </div>
  )
}

/** A small mock of what the accent colors: the input, a switch, a picked choice, a button, selected text. */
function AccentPreview() {
  return (
    <div class="pointer-events-none flex flex-col gap-3 rounded-box border border-line bg-bg p-3 select-none" aria-hidden="true">
      <div class="flex items-center rounded-box border border-accent bg-raised py-1.5 pr-1.5 pl-3 text-[13px] text-bright">
        <span>
          Look at <span class="bg-accent/35">src/main.ts</span>
          <span class="caret" />
        </span>
        <span class="ml-auto flex size-7 items-center justify-center text-bright">
          <CornerDownLeft size={15} />
        </span>
      </div>
      <div class="flex items-center gap-4 text-[12.5px]">
        <span class="flex items-center gap-2 text-text">
          <span class="relative h-4 w-7 rounded-full bg-accent">
            <span class="absolute top-0.5 left-3.5 size-3 rounded-full bg-bg" />
          </span>
          Sound
        </span>
        <span class="flex items-center gap-1.5 rounded-ui bg-hover px-2 py-0.5 text-bright">
          <Check size={13} class="text-accent" />
          careful
        </span>
        <span class="text-accent underline underline-offset-2">a link</span>
        <span class="ml-auto rounded-ui bg-accent px-2.5 py-1 text-[12px] font-medium text-bg">Open a project</span>
      </div>
    </div>
  )
}
