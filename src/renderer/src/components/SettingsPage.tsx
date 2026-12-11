import type { MokaStatus } from '../../../preload'
import { ArrowLeft, Bell, Check, CornerDownLeft, FolderTree, Layers, PanelLeft, Palette, Play, Plug, Plus, RotateCcw, Server, Shield, UserRoundCog } from 'lucide-solid'
import { createRenderEffect, createSignal, For, Match, Show, Switch, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'
import { accentColor, ACCENTS, CODE_THEMES, DEFAULT_PREFS, LINE_MAX, LINE_MIN, terminalColors, TEXT_MAX, TEXT_MIN, TONES, type TerminalColor, type TextPart, type Accent, type Attention, type CodeTheme, type HostState, type Prefs, type SessionInfo, type Tone } from '../../../core/events'
import { preview, TONE_NAMES } from '../chime'
import { CodeBlock } from './CodeBlock'
import { FontPicker } from './FontPicker'
import { MokaSandboxesPage } from './SandboxesPage'
import { MokaContextPage, MokaMcpPage, mokaDirty, mokaProblems, MokaRolesPage, MokaServersPage, type MokaPart } from './MokaSettings'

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
export function SettingsPage(props: {
  prefs: Prefs
  onChange: (change: Partial<Prefs>) => void
  /** moka's config was saved: the lists moka gives change. */
  onMokaSaved: () => void
  /** Whether moka's servers answer, and their models (the window's); asking again now. */
  status: MokaStatus | undefined
  checking: boolean
  onCheck: () => void
  /** Every session, and the remote hosts (Sandboxes: who uses which, and where). */
  sessions: SessionInfo[]
  hosts: Record<string, HostState>
  /** A sandbox setup session can start on `host`; starts one (Sandboxes). */
  canAgent: (host: string) => boolean
  onAgent: (host: string, sandbox?: string, text?: string) => void
  /** Back to where the settings were opened from. */
  onClose: () => void
}) {
  const set = (change: Partial<Prefs>) => props.onChange(change)
  const calling = () => props.prefs.notifications || props.prefs.sound
  /** The volume while the slider is dragged (saved when let go). */
  const [dragged, setDragged] = createSignal<number>()
  const volume = () => dragged() ?? props.prefs.volume

  return (
    <div class="flex min-h-0 flex-1">
      <nav aria-label="Settings" class="flex w-56 shrink-0 flex-col gap-4 overflow-y-auto divide-r bg-side px-3 pt-3 pb-6">
        <button
          type="button"
          class="flex h-8 items-center gap-2 self-start rounded-ui px-2 text-label text-muted hover:bg-hover hover:text-bright"
          title="Back (Esc)"
          onClick={() => props.onClose()}
        >
          <ArrowLeft size={15} />
          Back
        </button>
        <h1 class="px-2 text-read font-semibold text-bright">Settings</h1>
        <For each={GROUPS}>
          {(group) => (
            <div class="flex flex-col gap-0.5">
              <div class="px-2 pb-1 text-meta font-medium tracking-wide text-muted uppercase">{group.title}</div>
              <For each={group.pages}>
                {(item) => (
                  <button
                    type="button"
                    aria-current={page() === item.id ? 'page' : undefined}
                    class="flex h-8 items-center gap-2.5 rounded-ui px-2 text-left text-label text-text hover:bg-hover aria-[current=page]:bg-hover aria-[current=page]:text-bright"
                    onClick={() => setPage(item.id)}
                  >
                    <Dynamic component={item.icon} size={15} class="shrink-0 text-muted" />
                    <span class="flex-1 truncate">{item.label}</span>
                    <PageMark page={item.id} />
                  </button>
                )}
              </For>
            </div>
          )}
        </For>
      </nav>
      <div class="flex-1 overflow-y-auto">
        <div class="mx-auto flex max-w-[680px] flex-col gap-6 px-8 pt-10 pb-24">
          <Switch>
            <Match when={page() === 'notifications'}>
              <Header title="Notifications" note="Only for sessions you are not looking at. Saved as you change them." />
              <Section>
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
                <span class="w-9 text-right font-mono text-small text-muted">{volume()}%</span>
              </Row>
              <div class="px-4 pt-3 pb-1 text-meta font-medium tracking-wide text-muted uppercase">Call me when</div>
              <For each={CALLS}>
                {(call) => (
                  <Row label={call.label} description={call.description} dim={!calling()}>
                    <Show when={props.prefs.sound}>
                      <select
                        class="field h-7 py-0 text-small text-text"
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
            </Match>
            <Match when={page() === 'appearance'}>
              <Header title="Appearance" note="Saved as you change it." />
              <Section>
              <Accents prefs={props.prefs} onChange={set} />
              <Row label="Interface font" description="Messages, menus and settings">
                <FontPicker
                  label="Interface font"
                  value={props.prefs.fontUi}
                  bundled="Ubuntu"
                  css="'Ubuntu', system-ui, sans-serif"
                  onPick={(fontUi) => set({ fontUi })}
                />
              </Row>
              <Row label="Code font" description="Code, tool lines and paths (monospace fonts)">
                <FontPicker
                  label="Code font"
                  value={props.prefs.fontMono}
                  bundled="Ubuntu Mono"
                  css="'Ubuntu Mono', ui-monospace, monospace"
                  mono
                  onPick={(fontMono) => set({ fontMono })}
                />
              </Row>
            </Section>
            <Section title="Terminal" rule>
              <Row label="In bold" description="All of a terminal's text in the code font's bold">
                <Toggle on={props.prefs.terminalBold} label="Terminal in bold" onChange={(on) => set({ terminalBold: on })} />
              </Row>
              <TerminalColors prefs={props.prefs} onChange={set} />
            </Section>
            <Section title="Layout" rule>
              <Row
                label="Chat width"
                description={
                  {
                    narrow: 'The conversation in 860 px',
                    wide: 'With the chat: 70 % of it, from 860 to 1280 px',
                    full: 'All the chat’s width',
                  }[props.prefs.chatWidth]
                }
              >
                <Segmented
                  label="Chat width"
                  value={props.prefs.chatWidth}
                  options={[
                    { value: 'narrow', label: 'Narrow' },
                    { value: 'wide', label: 'Wide' },
                    { value: 'full', label: 'Full' },
                  ]}
                  onChange={(width) => set({ chatWidth: width as Prefs['chatWidth'] })}
                />
              </Row>
              <Row label="Dividers" description="The lines between the sidebar, the chat and the project panel">
                <div class="flex items-center gap-2">
                  <Segmented
                    label="Divider width"
                    value={String(props.prefs.dividerWidth)}
                    options={[
                      { value: '1', label: '1 px' },
                      { value: '2', label: '2 px' },
                      { value: '3', label: '3 px' },
                    ]}
                    onChange={(width) => set({ dividerWidth: Number(width) as Prefs['dividerWidth'] })}
                  />
                  <ColorField
                    label="Divider color"
                    value={props.prefs.dividerColor}
                    initial={DEFAULT_PREFS.dividerColor}
                    variable="--color-divider"
                    onSave={(dividerColor) => set({ dividerColor })}
                  />
                </div>
              </Row>
              <Row label="Side panels" description="The background of the sidebar and the project panel (the chat stays black)">
                <ColorField
                  label="Side panels color"
                  value={props.prefs.sideColor}
                  initial={DEFAULT_PREFS.sideColor}
                  variable="--color-side"
                  onSave={(sideColor) => set({ sideColor })}
                />
              </Row>
            </Section>
            <Section title="Code" rule>
              <Row label="Code colors" description="Syntax highlighting in code blocks">
                <select
                  class="field h-7 py-0 text-small text-text"
                  aria-label="Code colors"
                  value={props.prefs.codeTheme}
                  onChange={(event) => set({ codeTheme: event.currentTarget.value as CodeTheme })}
                >
                  <For each={Object.entries(CODE_THEMES)}>{([name, label]) => <option value={name}>{label}</option>}</For>
                </select>
              </Row>
              <Row label="Line height" description="Files, diffs, code blocks and terminals">
                <div class="flex items-center gap-1.5">
                  <Stepper
                    value={props.prefs.codeLineHeight}
                    min={LINE_MIN}
                    max={LINE_MAX}
                    step={5}
                    show={(value) => (value / 100).toFixed(2)}
                    label="Line height"
                    onChange={(codeLineHeight) => set({ codeLineHeight })}
                  />
                  <button
                    type="button"
                    class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright disabled:invisible"
                    title={`Back to ${(DEFAULT_PREFS.codeLineHeight / 100).toFixed(2)}`}
                    aria-label="Reset the line height"
                    disabled={props.prefs.codeLineHeight === DEFAULT_PREFS.codeLineHeight}
                    onClick={() => set({ codeLineHeight: DEFAULT_PREFS.codeLineHeight })}
                  >
                    <RotateCcw size={12} />
                  </button>
                </div>
              </Row>
              <div class="px-4 pb-2">
                <CodeBlock lang="typescript" text={CODE_PREVIEW} />
              </div>
            </Section>
            <Section title="Text sizes" note="In px; Ctrl+= and Ctrl+− zoom everything" rule>
              <For each={TEXT_ROWS}>
                {(row) => (
                  <Row label={row.label} description={row.description}>
                    <div class="flex items-center gap-1.5">
                      <Stepper
                        value={props.prefs.textSizes[row.part]}
                        min={TEXT_MIN}
                        max={TEXT_MAX}
                        label={`${row.label} text size`}
                        onChange={(size) => set({ textSizes: { [row.part]: size } as Prefs['textSizes'] })}
                      />
                      <button
                        type="button"
                        class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright disabled:invisible"
                        title={`Back to ${DEFAULT_PREFS.textSizes[row.part]} px`}
                        aria-label={`Reset the ${row.label.toLowerCase()} text size`}
                        disabled={props.prefs.textSizes[row.part] === DEFAULT_PREFS.textSizes[row.part]}
                        onClick={() => set({ textSizes: { [row.part]: DEFAULT_PREFS.textSizes[row.part] } as Prefs['textSizes'] })}
                      >
                        <RotateCcw size={12} />
                      </button>
                    </div>
                  </Row>
                )}
              </For>
            </Section>
            </Match>
            <Match when={page() === 'sidebar'}>
              <Header title="Sidebar and home" note="Saved as you change them." />
              <Section>
              <Row label="Sidebar side" description="The project panel (files, changes, role & sandbox) takes the other side">
                <Segmented
                  label="Sidebar side"
                  value={props.prefs.sidebarSide}
                  options={[
                    { value: 'left', label: 'Left' },
                    { value: 'right', label: 'Right' },
                  ]}
                  onChange={(side) => set({ sidebarSide: side as Prefs['sidebarSide'] })}
                />
              </Row>
              <Row label="Sessions per project" description="Shown in the sidebar before “more…”">
                <Stepper value={props.prefs.sidebarSessions} min={1} max={50} label="Sessions per project" onChange={(n) => set({ sidebarSessions: n })} />
              </Row>
              <Row label="Recent sessions" description="On the home page (0: none)">
                <Stepper value={props.prefs.recentSessions} min={0} max={20} label="Recent sessions" onChange={(n) => set({ recentSessions: n })} />
              </Row>
            </Section>
            </Match>
            <Match when={page() === 'files'}>
              <Header title="Files" note="Saved as you change them." />
              <Section>
              <Row label="Delete to the trash" description="From the file tree, on this machine (a remote host has no trash: deleted for good there)">
                <Toggle on={props.prefs.deleteToTrash} label="Delete to the trash" onChange={(on) => set({ deleteToTrash: on })} />
              </Row>
              <Row label="Ask before deleting for good" description="Once more, in the menu: a file deleted for good cannot come back">
                <Toggle on={props.prefs.confirmPermanentDelete} label="Ask before deleting for good" onChange={(on) => set({ confirmPermanentDelete: on })} />
              </Row>
              <Row label="Ask before a big copy in" description="Pasting or dropping from outside more than this">
                <input
                  type="number"
                  class="field h-7 w-24 py-0 text-right font-mono text-small disabled:opacity-40"
                  aria-label="Size that asks first, in MB"
                  min={1}
                  value={props.prefs.bringWarnMb}
                  disabled={!props.prefs.bringWarn}
                  onChange={(event) => {
                    const mb = Math.round(Number(event.currentTarget.value))
                    if (mb >= 1) set({ bringWarnMb: mb })
                    else event.currentTarget.value = String(props.prefs.bringWarnMb)
                  }}
                />
                <span class="text-small text-muted">MB</span>
                <Toggle on={props.prefs.bringWarn} label="Ask before a big copy in" onChange={(on) => set({ bringWarn: on })} />
              </Row>
            </Section>
            </Match>
            <Match when={page() === 'servers'}>
              <MokaServersPage onSaved={props.onMokaSaved} status={props.status} checking={props.checking} onCheck={props.onCheck} />
            </Match>
            <Match when={page() === 'roles'}>
              <MokaRolesPage prefs={props.prefs} onSaved={props.onMokaSaved} />
            </Match>
            <Match when={page() === 'context'}>
              <MokaContextPage onSaved={props.onMokaSaved} />
            </Match>
            <Match when={page() === 'mcp'}>
              <MokaMcpPage onSaved={props.onMokaSaved} />
            </Match>
            <Match when={page() === 'sandboxes'}>
              <MokaSandboxesPage
                onSaved={props.onMokaSaved}
                sessions={props.sessions}
                hosts={props.hosts}
                canAgent={props.canAgent}
                onAgent={props.onAgent}
              />
            </Match>
          </Switch>
        </div>
      </div>
    </div>
  )
}

/** A few lines that show a theme's colors: keywords, strings, numbers, a comment, a type, a call. */
const CODE_PREVIEW = `// Brew a cup, then serve it
async function brew(beans: string[], strength = 2): Promise<Cup> {
  const cup = { size: 'large', shots: strength * 1.5 }
  return serve(cup, \`\${beans.length} beans\`)
}`

type PageId = 'notifications' | 'appearance' | 'sidebar' | 'files' | MokaPart

const GROUPS: { title: string; pages: { id: PageId; label: string; icon: typeof Bell }[] }[] = [
  {
    title: 'mokaccino',
    pages: [
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'appearance', label: 'Appearance', icon: Palette },
      { id: 'sidebar', label: 'Sidebar and home', icon: PanelLeft },
      { id: 'files', label: 'Files', icon: FolderTree },
    ],
  },
  {
    title: 'moka',
    pages: [
      { id: 'servers', label: 'Servers', icon: Server },
      { id: 'roles', label: 'Roles', icon: UserRoundCog },
      { id: 'context', label: 'Context', icon: Layers },
      { id: 'mcp', label: 'MCP servers', icon: Plug },
      { id: 'sandboxes', label: 'Sandboxes', icon: Shield },
    ],
  },
]

/** The page shown; kept while the settings are closed. */
const [page, setPage] = createSignal<PageId>('notifications')
/** Opens the settings at a page (the sandbox picker's "Manage sandboxes…"). */
export { setPage as setSettingsPage }

/** A moka page's mark in the menu: unsaved changes, or moka's problems with it. */
function PageMark(props: { page: PageId }) {
  const part = () =>
    (['servers', 'roles', 'context', 'mcp', 'sandboxes'].includes(props.page) ? (props.page as MokaPart) : undefined)
  return (
    <Show when={part()}>
      {(which) => (
        <>
          <Show when={mokaDirty(which())}>
            <span title="Not saved" aria-label="not saved" class="size-1.5 rounded-full bg-accent" />
          </Show>
          <Show when={mokaProblems(which()).length}>
            <span title="moka found problems" class="font-mono text-meta text-failed">
              {mokaProblems(which()).length}
            </span>
          </Show>
        </>
      )}
    </Show>
  )
}

export function Header(props: { title: string; note?: string }) {
  return (
    <div>
      <h2 class="text-[20px] font-semibold text-bright">{props.title}</h2>
      <Show when={props.note}>
        <p class="mt-1 text-label text-muted">{props.note}</p>
      </Show>
    </div>
  )
}

export function Section(props: { title?: string; note?: string; rule?: boolean; children: JSX.Element }) {
  return (
    <section class={props.rule ? 'border-t border-line pt-5' : ''}>
      <Show when={props.title}>
        <div class="mb-1 flex items-baseline gap-2">
          <h3 class="text-label font-medium text-bright">{props.title}</h3>
          <Show when={props.note}>
            <span class="text-small text-muted">{props.note}</span>
          </Show>
        </div>
      </Show>
      {/* No box: the page is the box. The rows' own padding is pulled back, so they line up with the title. */}
      <div class="-mx-4 flex flex-col">{props.children}</div>
    </section>
  )
}

export function Row(props: { label: string; description?: string; dim?: boolean; children: JSX.Element }) {
  return (
    <div class={`flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 transition-opacity ${props.dim ? 'opacity-50' : ''}`}>
      {/* Narrow, the controls go under the label rather than squeezing it. */}
      <div class="flex min-w-48 flex-1 flex-col">
        <span class="text-label text-text">{props.label}</span>
        <Show when={props.description}>
          <span class="text-small text-muted">{props.description}</span>
        </Show>
      </div>
      <div class="ml-auto flex shrink-0 items-center gap-2">{props.children}</div>
    </div>
  )
}

export function Toggle(props: { on: boolean; label: string; onChange: (on: boolean) => void }) {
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

export function Segmented(props: {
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
            class="h-6 rounded-[4px] px-2.5 text-small text-muted hover:text-bright aria-checked:bg-hover aria-checked:text-bright"
            onClick={() => props.onChange(option.value)}
          >
            {option.label}
          </button>
        )}
      </For>
    </div>
  )
}

export function Stepper(props: {
  value: number
  min: number
  max: number
  label: string
  onChange: (value: number) => void
  /** How much a click adds or takes (1). */
  step?: number
  /** What it shows of `value` (the number). */
  show?: (value: number) => string
}) {
  const step = (by: number) => props.onChange(Math.min(props.max, Math.max(props.min, props.value + by * (props.step ?? 1))))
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
      <span class="min-w-7 text-center font-mono text-small text-bright">{props.show ? props.show(props.value) : props.value}</span>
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

export const ACCENT_NAMES: Record<Accent, string> = {
  green: 'Green',
  teal: 'Teal',
  blue: 'Blue',
  violet: 'Violet',
  pink: 'Pink',
  orange: 'Orange',
  custom: 'Your own',
}

/** The text sizes' rows (Settings › Appearance). */
const TEXT_ROWS: { part: TextPart; label: string; description: string }[] = [
  { part: 'chat', label: 'Chat', description: 'Replies, your messages, the message box' },
  { part: 'trail', label: 'Trail', description: 'Thoughts, tool lines, questions' },
  { part: 'code', label: 'Code', description: 'Code in replies, thoughts and markdown files' },
  { part: 'file', label: 'File viewer', description: 'A file opened in a tab, its line numbers' },
  { part: 'terminal', label: 'Terminal', description: 'A terminal tab' },
  { part: 'sidebar', label: 'Sidebar', description: 'Projects and sessions: text and rows' },
  { part: 'panel', label: 'Project panel', description: 'Sessions, files, changes, role & sandbox: text and rows' },
]

const HEX = /^#[0-9a-f]{6}$/i

/**
 * A color of the settings: a picker and its hex, shown live while they move
 * (`variable`, on the window), saved once let go; reset to as it came.
 */
function ColorField(props: { label: string; value: string; initial: string; variable: string; onSave: (color: string) => void }) {
  const [hex, setHex] = createSignal<string>()
  const show = (color: string) => document.documentElement.style.setProperty(props.variable, color)
  return (
    <div class="flex items-center gap-1.5">
      <input
        type="color"
        aria-label={`Pick the ${props.label.toLowerCase()}`}
        class="h-7 w-9 cursor-pointer rounded-ui border border-line bg-bg p-0.5"
        value={props.value}
        onInput={(event) => show(event.currentTarget.value)}
        onChange={(event) => props.onSave(event.currentTarget.value.toLowerCase())}
      />
      <input
        type="text"
        aria-label={`${props.label} as hex`}
        spellcheck={false}
        maxLength={7}
        class={`field h-7 w-22 py-0 font-mono text-small ${hex() !== undefined && !HEX.test(hex()!) ? 'border-failed!' : ''}`}
        value={hex() ?? props.value}
        onInput={(event) => {
          const value = event.currentTarget.value.trim()
          setHex(value)
          if (HEX.test(value)) show(value)
        }}
        onChange={(event) => {
          const value = event.currentTarget.value.trim()
          if (HEX.test(value)) props.onSave(value.toLowerCase())
          else show(props.value)
          setHex(undefined)
        }}
      />
      <button
        type="button"
        class="flex size-7 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright disabled:invisible"
        title="Back to the color as it came"
        aria-label={`Reset the ${props.label.toLowerCase()}`}
        disabled={props.value === props.initial}
        onClick={() => props.onSave(props.initial)}
      >
        <RotateCcw size={12} />
      </button>
    </div>
  )
}

/** The terminal's colors in the settings, as its preview shows them: the 8 normal and 8 bright ANSI ones, then its own three. */
const TERMINAL_LINES: { label: string; words: [string, TerminalColor][] }[] = [
  {
    label: 'normal',
    words: (['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const).map((name) => [name, name]),
  },
  {
    label: 'bright',
    words: (['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'] as const).map((name) => [
      name,
      `bright${name[0]!.toUpperCase()}${name.slice(1)}` as TerminalColor,
    ]),
  },
  {
    label: '$',
    words: [
      ['text', 'foreground'],
      ['selection', 'selection'],
      ['background', 'background'],
    ],
  },
]

/** `brightRed` → "bright red". */
const colorName = (name: TerminalColor) => name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`)

/**
 * The terminal's colors: a preview whose words are the colors, each a picker
 * (the preview follows it as it moves, saved once let go); a changed color
 * can go back to as it came, or all of them at once.
 */
function TerminalColors(props: { prefs: Prefs; onChange: (change: Partial<Prefs>) => void }) {
  const [draft, setDraft] = createSignal<Partial<Record<TerminalColor, string>>>({})
  const colors = () => ({ ...terminalColors(props.prefs), ...draft() })
  const changed = (name: TerminalColor) => props.prefs.terminalColors[name] !== undefined
  const save = (name: TerminalColor, value: string | null) => {
    setDraft((now) => Object.fromEntries(Object.entries(now).filter(([key]) => key !== name)))
    props.onChange({ terminalColors: { [name]: value } as Prefs['terminalColors'] })
  }
  const paint = (element: HTMLElement, property: string, value: () => string) =>
    createRenderEffect(() => element.style.setProperty(property, value()))

  /** A word in its color; the picker is laid over it, unseen. Selection paints behind, background outlines. */
  const word = (text: string, name: TerminalColor) => (
    <span class="relative">
      <span
        class="relative inline-block rounded-[2px] px-0.5"
        ref={(element) => {
          if (name === 'selection') {
            paint(element, 'background', () => colors().selection)
            paint(element, 'color', () => colors().background)
          }
          else if (name === 'background') paint(element, 'outline', () => `1px solid ${colors().foreground}`)
          else paint(element, 'color', () => colors()[name])
        }}
      >
        {text}
        <input
          type="color"
          title={`${colorName(name)}: ${colors()[name]}`}
          aria-label={`Terminal ${colorName(name)}`}
          class="absolute inset-0 size-full cursor-pointer opacity-0"
          value={colors()[name]}
          onInput={(event) => {
            const value = event.currentTarget.value.toLowerCase()
            setDraft((now) => ({ ...now, [name]: value }))
          }}
          onChange={(event) => save(name, event.currentTarget.value.toLowerCase())}
        />
      </span>
      <Show when={changed(name)}>
        <button
          type="button"
          class="absolute -top-2 -right-2.5 flex size-3.5 items-center justify-center rounded-full bg-bg text-muted hover:text-bright"
          title="Back to the color as it came"
          aria-label={`Reset the terminal ${colorName(name)}`}
          onClick={() => save(name, null)}
        >
          <RotateCcw size={8} />
        </button>
      </Show>
    </span>
  )

  return (
    <div class="flex flex-col gap-2 px-4 py-2">
      <div class="flex h-7 items-center gap-3">
        <span class="text-label text-text">Colors</span>
        <span class="flex-1 text-small text-muted">A click on a word</span>
        <button
          type="button"
          class="flex h-7 items-center gap-1 rounded-ui px-2 text-small text-muted hover:bg-hover hover:text-bright disabled:invisible"
          disabled={!Object.keys(props.prefs.terminalColors).length}
          onClick={() =>
            props.onChange({
              terminalColors: Object.fromEntries(Object.keys(props.prefs.terminalColors).map((name) => [name, null])) as Prefs['terminalColors'],
            })
          }
        >
          <RotateCcw size={12} /> Reset all
        </button>
      </div>
      <div
        class={`flex flex-col gap-1.5 rounded-ui border border-line px-3 py-2 font-mono text-small ${props.prefs.terminalBold ? 'font-bold' : ''}`}
        ref={(element) => {
          paint(element, 'background', () => colors().background)
          paint(element, 'color', () => colors().foreground)
        }}
      >
        <For each={TERMINAL_LINES}>
          {(line) => (
            <div class="flex flex-wrap items-baseline gap-x-3">
              <span class="w-14 shrink-0 text-muted">{line.label}</span>
              <For each={line.words}>{([text, name]) => word(text, name)}</For>
            </div>
          )}
        </For>
      </div>
    </div>
  )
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
  const adjusted = () =>
    chosen() !== 'custom' && [undefined, ACCENTS[chosen()]].every((same) => same !== props.prefs.accentColors[chosen()])
  const save = (value: string) => props.onChange({ accentColors: { [chosen()]: value.toLowerCase() } })
  const [hex, setHex] = createSignal<string>()

  return (
    <div class="flex flex-col gap-3 px-4 py-3">
      <div class="flex items-center gap-3">
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-label text-text">Accent color</span>
          <span class="text-small text-muted">Focus, borders, switches, checks (done stays green)</span>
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
                class={`flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-bg ${chosen() === name ? 'ring-2 ring-bright' : 'hover:ring-1 hover:ring-edge'} ${name === 'custom' ? 'ml-1.5' : ''}`}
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
        <span class="text-small text-muted">{chosen() === 'custom' ? 'Your color' : `Adjust ${ACCENT_NAMES[chosen()].toLowerCase()}`}</span>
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
          class={`field h-7 w-22 py-0 font-mono text-small ${hex() !== undefined && !/^#[0-9a-f]{6}$/i.test(hex()!) ? 'border-failed!' : ''}`}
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
          class="flex h-7 items-center gap-1 rounded-ui px-2 text-small text-muted hover:bg-hover hover:text-bright disabled:invisible"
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
      <div class="flex items-center rounded-box border border-accent bg-raised py-1.5 pr-1.5 pl-3 text-label text-bright">
        <span>
          Look at <span class="bg-accent/35">src/main.ts</span>
          <span class="caret" />
        </span>
        <span class="ml-auto flex size-7 items-center justify-center text-bright">
          <CornerDownLeft size={15} />
        </span>
      </div>
      <div class="flex items-center gap-4 text-small">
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
        <span class="ml-auto rounded-ui bg-accent px-2.5 py-1 text-small font-medium text-bg">Open a project</span>
      </div>
    </div>
  )
}
