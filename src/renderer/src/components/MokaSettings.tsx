/**
 * moka's config, as forms (FOUNDATIONAL_DECISIONS.md): Servers, Roles,
 * Context, MCP servers. Each part is edited as a draft, kept while the
 * pages change, saved with its Save button, then checked by moka.
 */
import { Ban, Check, ChevronRight, Copy, Plus, RefreshCw, Trash2, TriangleAlert } from 'lucide-solid'
import { createEffect, createSignal, For, Index, on, onMount, Show, untrack, type JSX } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import {
  ACCENTS,
  accentColor,
  CONTEXT_KEYS,
  ROLE_DEFAULTS,
  ROLE_TOOLS,
  SERVER_TYPES,
  type Accent,
  CHANGED_ON_DISK,
  type ConfigProblem,
  type ContextValues,
  type McpEntry,
  type Prefs,
  type RoleEntry,
  type SandboxEntry,
  type ServerEntry,
  type ServerType,
  type ToolLevel,
} from '../../../core/events'
import type { MokaConfig, MokaParts, MokaStatus } from '../../../preload'
import { ago } from '../format'
import { ACCENT_NAMES, Header, Row, Section, Segmented, Toggle } from './SettingsPage'
import { errorText } from '../notices'
import { paint } from './SettingsRow'

export type MokaPart = keyof MokaParts

// -- state ------------------------------------------------------------------

const [loaded, setLoaded] = createSignal<MokaConfig>()
const [saved, setSaved] = createStore<Partial<MokaParts>>({})
const [drafts, setDrafts] = createStore<Partial<MokaParts>>({})
/** For the other moka pages (Sandboxes): the config as read, and the drafts. */
export { drafts, loaded, saved, setDrafts }
const [problems, setProblems] = createSignal<ConfigProblem[]>([])
const [status, setStatus] = createStore<Partial<Record<MokaPart, { busy?: boolean; error?: string; done?: boolean }>>>({})
let loading: Promise<void> | undefined
/** Per part: the files changed on disk under unsaved changes (the agent, a hand edit). */
const [stale, setStale] = createStore<Partial<Record<MokaPart, boolean>>>({})
/** Why moka's config could not be read (a page says so, rather than "Reading…" for ever). */
const [unreadable, setUnreadable] = createSignal<string>()

export const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const PARTS: MokaPart[] = ['servers', 'roles', 'context', 'mcp', 'sandboxes']

/**
 * Reads moka's config (once; again with `force`, as when it changes on
 * disk). A part with no unsaved change takes what is read; one with
 * changes keeps them, and what it was read as (its save is refused over
 * other changes), and is marked `stale` when the files differ.
 */
function load(force = false): Promise<void> {
  if (loading && !force) return loading
  loading = window.mokaccino.mokaConfig().then(
    (config) => {
      setUnreadable(undefined)
      setLoaded(config)
      const parts: MokaParts = {
        servers: config.servers,
        roles: config.roles,
        context: config.context.values,
        mcp: config.mcp,
        sandboxes: config.sandboxes,
      }
      for (const part of PARTS) {
        if (mokaDirty(part)) {
          if (JSON.stringify(parts[part]) !== JSON.stringify(saved[part])) setStale(part, true)
          continue
        }
        setSaved(part, reconcile(clone(parts[part])) as never)
        setDrafts(part, reconcile(clone(parts[part])) as never)
        setStale(part, false)
      }
      setProblems(config.problems)
    },
    (error: unknown) => {
      // Not kept: the next page or change reads again.
      loading = undefined
      setUnreadable(errorText(error))
    },
  )
  return loading
}

// Changed on disk (a save, the agent of a setup session, a hand edit): read again, once read at all.
window.mokaccino.onMokaChanged(() => {
  if (loading) void load(true)
})

export function mokaDirty(part: MokaPart): boolean {
  return drafts[part] !== undefined && JSON.stringify(drafts[part]) !== JSON.stringify(saved[part])
}

/** Which file each part is: moka's problems are found by it. */
const FILES: Record<MokaPart, (file: string) => boolean> = {
  servers: (file) => file === 'servers.toml',
  roles: (file) => /^(projects\/[^/]+\/)?roles\//.test(file),
  context: (file) => file === 'context.toml',
  mcp: (file) => file === 'mcp.toml',
  sandboxes: (file) => /^(projects\/[^/]+\/)?sandboxes\//.test(file),
}

export function mokaProblems(part: MokaPart): ConfigProblem[] {
  return problems().filter((problem) => problem.file !== null && FILES[part](problem.file))
}

/** moka's problems that belong to no form (sandboxes, other files, none). */
function otherProblems(): ConfigProblem[] {
  return problems().filter((problem) => problem.file === null || !Object.values(FILES).some((is) => is(problem.file!)))
}

/** Saves a part; refused when its files changed since read, unless `over` (the user's choice). */
async function save(part: MokaPart, onSaved: () => void, over = false): Promise<void> {
  setStatus(part, reconcile({ busy: true }))
  try {
    const value = clone(unwrap(drafts[part]))
    const base = over || saved[part] === undefined ? undefined : JSON.stringify(saved[part])
    const { problems: found, part: now } = await window.mokaccino.saveMoka(part, value as never, base)
    // What is on disk now: the base of the next save; the form too, unless typed into meanwhile.
    if (JSON.stringify(drafts[part]) === JSON.stringify(value)) setDrafts(part, reconcile(clone(now)) as never)
    setSaved(part, reconcile(clone(now)) as never)
    setStale(part, false)
    setProblems(found)
    // The sandbox files as now written (the File view), without touching the other parts' drafts.
    if (part === 'sandboxes') {
      const read = await window.mokaccino.mokaConfig().catch(() => undefined)
      if (read) setLoaded((config) => config && { ...config, sandboxFiles: read.sandboxFiles, unread: read.unread })
    }
    setStatus(part, reconcile({ done: true }))
    onSaved()
  } catch (failure) {
    const why = errorText(failure)
    if (why === CHANGED_ON_DISK) setStale(part, true)
    setStatus(part, reconcile(why === CHANGED_ON_DISK ? {} : { error: why }))
  }
}

/**
 * Copies a role or a sandbox into a project (`projects/<key>/`): same name,
 * so it replaces the global one there, until renamed. Saved at once when
 * the part has no unsaved change; else added to the drafts, for the user's
 * save. A copy already there is left as it is. Its name and project, to open it.
 */
export async function copyToProject(
  part: 'roles' | 'sandboxes',
  entry: RoleEntry | SandboxEntry,
  project: { path: string; host: string },
  onSaved: () => void,
): Promise<ConfigFocus> {
  const key = await window.mokaccino.mokaProject(project.path, project.host, true)
  const focus = { name: entry.name, project: key }
  const list = (drafts[part] ?? []) as (RoleEntry | SandboxEntry)[]
  if (list.some((one) => one.name === entry.name && one.project === key)) return focus
  const copy = { ...clone(unwrap(entry)), scope: 'local' as const, project: key }
  const dirty = mokaDirty(part)
  setDrafts(part, list.length, copy as never)
  if (!dirty) await save(part, onSaved)
  return focus
}

/** The unsaved changes dropped; stale, what is on disk now is read. */
function revert(part: MokaPart): void {
  setDrafts(part, reconcile(clone(saved[part])) as never)
  setStatus(part, reconcile({}))
  if (stale[part]) void load(true)
}

// -- shared pieces ----------------------------------------------------------

/** A moka page: its header, moka's other problems, its body once loaded, then the save bar. */
export function MokaPage(props: { part: MokaPart; title: string; note: string; file: string; onSaved: () => void; children: JSX.Element }) {
  onMount(() => void load())
  const unread = () => loaded()?.unread.filter((error) => FILES[props.part](error.split(':')[0]!)) ?? []
  return (
    <>
      <Header title={props.title} note={props.note} />
      <For each={unread()}>
        {(error) => <Problem text={`${error}. Saving replaces the file (the old one is kept as .bak).`} />}
      </For>
      <Show
        when={loaded()}
        fallback={<p class="text-label text-muted">{unreadable() ? `moka's config could not be read: ${unreadable()}` : "Reading moka's config…"}</p>}
      >
        {props.children}
      </Show>
      <Show when={otherProblems().length}>
        <details class="rounded-box border border-line px-4 py-2.5 text-small">
          <summary class="cursor-pointer text-muted">moka also reports {otherProblems().length} problem(s) elsewhere</summary>
          <ul class="mt-2 flex flex-col gap-1">
            <For each={otherProblems()}>
              {(problem) => (
                <li class="text-failed">
                  <Show when={problem.file}>
                    <span class="font-mono text-meta text-muted">{problem.file}: </span>
                  </Show>
                  {problem.message}
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
      <p class="font-mono text-meta text-muted/80">
        {loaded()?.folder}/{props.file}
      </p>
      <SaveBar part={props.part} onSaved={props.onSaved} />
    </>
  )
}

/** At the bottom of the page while it has changes; then what saving gave. */
function SaveBar(props: { part: MokaPart; onSaved: () => void }) {
  const state = () => status[props.part] ?? {}
  return (
    <div class="sticky bottom-4 z-10 flex flex-col gap-2">
      <Show when={state().error}>
        <p role="alert" class="rounded-box border border-failed/40 bg-bg px-4 py-2 text-small text-failed">
          {state().error}
        </p>
      </Show>
      <Show
        when={mokaDirty(props.part)}
        fallback={
          <Show when={state().done}>
            <p role="status" class="rounded-box border border-line bg-bg px-4 py-2.5 text-small text-muted">
              Saved. New sessions use it; an open session keeps its moka until it restarts.{' '}
              {mokaProblems(props.part).length ? 'moka found problems, shown above.' : 'moka found no problem.'}
            </p>
          </Show>
        }
      >
        <div class="pop flex items-center gap-3 rounded-box border border-edge bg-bg px-4 py-2.5">
          <span class={`size-1.5 rounded-full ${stale[props.part] ? 'bg-attention' : 'bg-accent'}`} />
          <span role={stale[props.part] ? 'alert' : undefined} class="flex-1 text-label text-text">
            {stale[props.part] ? 'The files changed on disk since: Revert takes them, Save writes yours over them' : 'Unsaved changes'}
          </span>
          <button type="button" class="button" disabled={state().busy} onClick={() => revert(props.part)}>
            Revert
          </button>
          <button
            type="button"
            class="button-primary"
            disabled={state().busy}
            onClick={() => void save(props.part, props.onSaved, !!stale[props.part])}
          >
            {stale[props.part] ? 'Save over' : 'Save'}
          </button>
        </div>
      </Show>
    </div>
  )
}

/**
 * One entry of a list, as a line (its summary); a click opens it below
 * for editing. `warn`: moka found problems with it.
 */
export function Entry(props: {
  open: boolean
  onToggle: () => void
  warn: boolean
  summary: JSX.Element
  children: JSX.Element
}) {
  return (
    <div class="border-line not-first:border-t">
      <button
        type="button"
        aria-expanded={props.open}
        class="flex h-11 w-full min-w-0 items-center gap-3 px-4 text-left hover:bg-hover"
        onClick={() => props.onToggle()}
      >
        <ChevronRight size={14} class={`shrink-0 text-muted transition-transform ${props.open ? 'rotate-90' : ''}`} />
        {props.summary}
        <Show when={props.warn}>
          <TriangleAlert size={14} class="shrink-0 text-failed" aria-label="moka found problems" />
        </Show>
      </button>
      <Show when={props.open}>
        <div class="flex flex-col gap-3 px-4 pt-1 pb-4 pl-11">{props.children}</div>
      </Show>
    </div>
  )
}

export function List(props: { empty: string; count: number; children: JSX.Element }) {
  return (
    <div class="overflow-hidden rounded-box border border-line">
      <Show when={props.count} fallback={<p class="px-4 py-3 text-label text-muted">{props.empty}</p>}>
        {props.children}
      </Show>
    </div>
  )
}

export function Field(props: { label: string; note?: string; wide?: boolean; children: JSX.Element }) {
  return (
    <label class={`flex min-w-0 flex-col gap-1 ${props.wide ? 'col-span-2' : ''}`}>
      <span class="text-small text-muted">{props.label}</span>
      {props.children}
      <Show when={props.note}>
        <span class="text-meta text-muted">{props.note}</span>
      </Show>
    </label>
  )
}

export function Text(props: { value: string | undefined; onInput: (value: string) => void; placeholder?: string; mono?: boolean; secret?: boolean; label: string }) {
  return (
    <input
      type={props.secret ? 'password' : 'text'}
      aria-label={props.label}
      spellcheck={false}
      autocomplete="off"
      class={`field h-8 w-full min-w-0 ${props.mono ? 'font-mono text-small' : ''}`}
      placeholder={props.placeholder}
      value={props.value ?? ''}
      onInput={(event) => props.onInput(event.currentTarget.value)}
    />
  )
}

/** A list edited as lines of text. */
export function Lines(props: { value: string[] | undefined; onChange: (value: string[]) => void; placeholder: string; label: string; rows?: number }) {
  return (
    <textarea
      aria-label={props.label}
      spellcheck={false}
      rows={props.rows ?? 3}
      class="field w-full resize-y py-1.5 font-mono text-small"
      placeholder={props.placeholder}
      value={(props.value ?? []).join('\n')}
      onInput={(event) => props.onChange(event.currentTarget.value.split('\n'))}
    />
  )
}

/** `NAME = value` lines (an environment, headers). */
function Pairs(props: { value: Record<string, string> | undefined; onChange: (value: Record<string, string>) => void; placeholder: string; label: string }) {
  const text = () =>
    Object.entries(props.value ?? {})
      .map(([key, value]) => `${key} = ${value}`)
      .join('\n')
  return (
    <textarea
      aria-label={props.label}
      spellcheck={false}
      rows={2}
      class="field w-full resize-y py-1.5 font-mono text-small"
      placeholder={props.placeholder}
      value={text()}
      onChange={(event) => {
        const pairs: Record<string, string> = {}
        for (const line of event.currentTarget.value.split('\n')) {
          const at = line.indexOf('=')
          if (at > 0) pairs[line.slice(0, at).trim()] = line.slice(at + 1).trim()
        }
        props.onChange(pairs)
      }}
    />
  )
}

export function Problem(props: { text: string }) {
  return (
    <p class="flex items-start gap-1.5 text-small text-failed">
      <TriangleAlert size={13} class="mt-0.5 shrink-0" />
      <span>{props.text}</span>
    </p>
  )
}

export function Remove(props: { label: string; onClick: () => void; extra?: JSX.Element }) {
  return (
    <div class="flex items-center gap-2 pt-1">
      {props.extra}
      <span class="flex-1" />
      <button type="button" class="button text-muted hover:text-failed" onClick={() => props.onClick()}>
        <Trash2 size={13} />
        {props.label}
      </button>
    </div>
  )
}

export function AddButton(props: { label: string; onClick: () => void }) {
  return (
    <div>
      <button type="button" class="button" onClick={() => props.onClick()}>
        <Plus size={14} />
        {props.label}
      </button>
    </div>
  )
}

/** At the right of a server's row: a dot and its model count, or why it gives none. */
function ServerState(props: { state: MokaStatus['servers'][number] | undefined; checking: boolean }) {
  return (
    <span class="flex w-44 shrink-0 items-center justify-end gap-2 text-small">
      <Show
        when={props.state}
        fallback={<span class="text-muted">{props.checking ? 'Checking…' : 'Not saved yet'}</span>}
      >
        {(state) => (
          <>
            <span class={`min-w-0 truncate ${state().reachable ? 'text-text' : 'text-failed'}`} title={state().error}>
              {state().reachable ? `${state().models} model${state().models === 1 ? '' : 's'}` : (state().error ?? 'no answer')}
            </span>
            <span class={`size-2 shrink-0 rounded-full ${state().reachable ? 'bg-done' : 'bg-failed'}`} aria-hidden="true" />
          </>
        )}
      </Show>
    </span>
  )
}

/** Every model moka lists now, from the saved servers: what a session can pick. */
function ModelList(props: { status: MokaStatus | undefined }) {
  const models = () => props.status?.models ?? []
  return (
    <section class="flex flex-col gap-2">
      <div class="flex items-baseline gap-2">
        <h3 class="text-label font-medium text-bright">Available models</h3>
        <span class="text-small text-muted">{models().length}: what a session can pick, from the saved servers.</span>
      </div>
      <List empty={props.status ? 'No model: no server lists one.' : 'Checking…'} count={models().length}>
        <div class="max-h-80 overflow-y-auto">
          <For each={models()}>
            {(model) => (
              <div class="flex h-9 min-w-0 items-center gap-3 border-line px-4 not-first:border-t">
                <span class="flex min-w-0 flex-1 items-center gap-2">
                  <span class="min-w-0 truncate font-mono text-label text-bright" title={model.name}>
                    {model.name}
                  </span>
                  <Show when={model.default}>
                    <span class="shrink-0 rounded-ui border border-line px-1.5 text-meta text-muted">default</span>
                  </Show>
                </span>
                <span class="w-36 shrink-0 truncate text-right font-mono text-small text-muted">{model.server}</span>
              </div>
            )}
          </For>
        </div>
      </List>
    </section>
  )
}

/** A free name: `base`, else `base-2`… */
export function freeName(base: string, taken: string[]): string {
  let name = base
  for (let n = 2; taken.includes(name); n++) name = `${base}-${n}`
  return name
}

const LEVEL_OPTIONS = [
  { value: 'no', label: 'Off' },
  { value: 'ask', label: 'Ask' },
  { value: 'yes', label: 'Yes' },
]

// -- servers ----------------------------------------------------------------

export function MokaServersPage(props: { onSaved: () => void; status: MokaStatus | undefined; checking: boolean; onCheck: () => void }) {
  const [open, setOpen] = createSignal<number>()
  // Fresh on opening the page; saving asks again too (the window's onMokaSaved).
  onMount(() => props.onCheck())
  /** A server as moka last saw it: only the saved file is asked, so a server not saved yet has none. */
  const seen = (name: string) => (saved.servers?.some((one) => one.name === name) ? props.status?.servers.find((one) => one.name === name) : undefined)
  const servers = () => drafts.servers ?? []
  const about = (name: string) =>
    mokaProblems('servers')
      .filter((problem) => problem.message.startsWith(`[servers.${name}]`))
      .map((problem) => problem.message.replace(/^\[servers\.[^\]]+\]\.?\s*/, ''))
  const general = () => mokaProblems('servers').filter((problem) => !/^\[servers\.[^\]]+\]/.test(problem.message))
  /** A new server of the type picked, nothing else filled: its name from the type, no key, no address. */
  const add = (type: ServerType) => {
    const base = { deepseek: 'deepseek', openrouter: 'openrouter', llamacpp: 'local', 'openai-compatible': 'server' }[type]
    setDrafts('servers', servers().length, { name: freeName(base, servers().map((server) => server.name)), type, rest: {} })
    setOpen(servers().length - 1)
  }
  return (
    <MokaPage part="servers" title="Servers" note="Where the models come from. API keys are environment variables ($NAME)." file="servers.toml" onSaved={props.onSaved}>
      <div class="-mb-2 flex items-center justify-end gap-2 text-small text-muted">
        <Show when={props.status?.checked}>{(checked) => <span>Checked {ago(checked())}</span>}</Show>
        <button
          type="button"
          class="flex h-6 items-center gap-1.5 rounded-ui px-2 hover:bg-hover hover:text-bright disabled:opacity-50"
          title="Ask each server again (only for its model list: no prompt is sent)"
          disabled={props.checking}
          onClick={() => props.onCheck()}
        >
          <RefreshCw size={12} class={props.checking ? 'animate-spin' : ''} />
          {props.checking ? 'Checking…' : 'Check again'}
        </button>
      </div>
      <List empty="No server yet: moka needs one to reach a model." count={servers().length}>
        <Index each={servers()}>
          {(server, index) => {
            const kind = () => SERVER_TYPES.find((known) => known.type === server().type) ?? SERVER_TYPES[3]
            const fixed = () => ('fixedUrl' in kind() ? (kind() as { fixedUrl: string }).fixedUrl : undefined)
            const literal = () => !!server().api_key && !server().api_key!.startsWith('$')
            const set = (change: Partial<ServerEntry>) => setDrafts('servers', index, change)
            return (
              <Entry
                open={open() === index}
                onToggle={() => setOpen(open() === index ? undefined : index)}
                warn={about(server().name).length > 0}
                summary={
                  <>
                    <span class="w-36 shrink-0 truncate font-mono text-label text-bright">{server().name || '…'}</span>
                    <span class="w-32 shrink-0 truncate text-small text-text">{kind().label}</span>
                    <span class="min-w-0 flex-1 truncate font-mono text-small text-muted">
                      {server().type === 'llamacpp' || server().type === 'openai-compatible'
                        ? server().base_url || ('defaultUrl' in kind() ? (kind() as { defaultUrl: string }).defaultUrl : '')
                        : literal()
                          ? 'key in the file'
                          : server().api_key || 'no key'}
                    </span>
                    <ServerState state={seen(server().name)} checking={props.checking} />
                  </>
                }
              >
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Name" note="Shown in the model picker.">
                    <Text label="Server name" mono value={server().name} onInput={(name) => set({ name })} />
                  </Field>
                  <Field label="Type">
                    <select
                      aria-label="Server type"
                      class="field h-8 w-full"
                      value={server().type}
                      onChange={(event) => set({ type: event.currentTarget.value as ServerType })}
                    >
                      <For each={SERVER_TYPES}>{(known) => <option value={known.type}>{known.label}</option>}</For>
                    </select>
                  </Field>
                  <Field label="Address" note={fixed() ? 'Fixed for this type.' : undefined}>
                    <Show when={!fixed()} fallback={<span class="flex h-8 items-center truncate font-mono text-small text-muted">{fixed()}</span>}>
                      <Text
                        label="Address"
                        mono
                        placeholder={'defaultUrl' in kind() ? (kind() as { defaultUrl: string }).defaultUrl : 'https://…/v1'}
                        value={server().base_url}
                        onInput={(base_url) => set({ base_url: base_url || undefined })}
                      />
                    </Show>
                  </Field>
                  <Field label="API key" note={literal() ? 'Written in the file as is: $NAME keeps it out.' : '$NAME: an environment variable.'}>
                    <Text
                      label="API key"
                      mono
                      secret={literal()}
                      placeholder={`$${server().type === 'openrouter' ? 'OPENROUTER' : server().type === 'deepseek' ? 'DEEPSEEK' : 'MY'}_API_KEY`}
                      value={server().api_key}
                      onInput={(api_key) => set({ api_key: api_key || undefined })}
                    />
                  </Field>
                  <Show when={server().type === 'openrouter'}>
                    <Field label="Models" note="One per line: what the picker offers.">
                      <Lines label="Models" placeholder="deepseek/deepseek-v4-flash" value={server().models} onChange={(models) => set({ models })} />
                    </Field>
                    <Field label="Providers" note="One per line, in order. Empty: OpenRouter picks.">
                      <Lines label="Providers" placeholder="deepseek" value={server().providers} onChange={(providers) => set({ providers })} />
                    </Field>
                  </Show>
                </div>
                <For each={about(server().name)}>{(text) => <Problem text={text} />}</For>
                <Remove
                  label="Remove"
                  onClick={() => {
                    setOpen(undefined)
                    setDrafts('servers', servers().filter((_, at) => at !== index))
                  }}
                />
              </Entry>
            )
          }}
        </Index>
      </List>
      <For each={general()}>{(problem) => <Problem text={problem.message} />}</For>
      {/* No type is assumed: the user picks it, then fills the rest. */}
      <div class="flex flex-col gap-2">
        <span class="text-label text-muted">Add a server</span>
        <div class="flex flex-wrap gap-2">
          <For each={SERVER_TYPES}>
            {(known) => (
              <button type="button" class="button" onClick={() => add(known.type)}>
                <Plus size={14} />
                {known.label}
              </button>
            )}
          </For>
        </div>
      </div>
      <ModelList status={props.status} />
    </MokaPage>
  )
}

// -- roles ------------------------------------------------------------------

/** A role's file, relative to moka's config folder. */
export function roleFileOf(role: Pick<RoleEntry, 'name' | 'scope' | 'project'>): string {
  return role.scope === 'local' ? `projects/${role.project}/roles/${role.name}.toml` : `roles/${role.name}.toml`
}

/** A project folder of moka's config, readable: `mokaccino_fe58` → `mokaccino`. */
export const projectLabel = (key: string | undefined): string => (key ?? '').replace(/_[0-9a-f]{4}$/, '')

/** Which role or sandbox to unfold: its name, and its project when it is a project's own. */
export interface ConfigFocus {
  name: string
  project?: string
}

export function MokaRolesPage(props: { prefs: Prefs; onSaved: () => void; focus?: ConfigFocus }) {
  const [open, setOpen] = createSignal<number>()
  const roles = () => drafts.roles ?? []
  // Opened on a role (from the right panel): that one unfolded, once the roles are there.
  createEffect(on([() => props.focus, () => roles().length], ([focus]) => {
    const index = focus ? roles().findIndex((role) => role.name === focus.name && role.project === focus.project) : -1
    if (index >= 0) setOpen(index)
  }))
  /** The MCP servers a role can allow: those of mcp.toml, and any the role names. */
  const mcpNames = (role: RoleEntry) => [...new Set([...(drafts.mcp ?? []).map((server) => server.name), ...Object.keys(role.mcps)])]
  const about = (role: RoleEntry) => mokaProblems('roles').filter((problem) => problem.file === roleFileOf(role))
  const add = (from?: RoleEntry) => {
    const name = freeName(from ? `${from.name}-copy` : 'role', roles().map((role) => role.name))
    const role: RoleEntry = from
      ? { ...clone(unwrap(from)), name }
      : {
          name,
          description: '',
          prompt: 'You are a helpful assistant that can interact with a computer.',
          color: '',
          require_sandbox: false,
          preserve_thinking: ROLE_DEFAULTS.preserve_thinking,
          tool_timeout: ROLE_DEFAULTS.tool_timeout,
          tools: { read: 'yes', write: 'ask', edit: 'ask', bash: 'ask', ask: 'yes' },
          mcps: {},
          bash_ask: [],
          bash_deny: [],
          rest: {},
        }
    setDrafts('roles', roles().length, role)
    setOpen(roles().length - 1)
  }
  return (
    <MokaPage part="roles" title="Roles" note="A role is a prompt and what its tools may do. Pick one per session (the mode)." file="roles/" onSaved={props.onSaved}>
      <List empty="No role yet." count={roles().length}>
        <Index each={roles()}>
          {(role, index) => {
            const set = (change: Partial<RoleEntry>) => setDrafts('roles', index, change)
            const swatch = () => (/^#[0-9a-fA-F]{6}/.test(role().color) ? role().color.slice(0, 7) : undefined)
            return (
              <Entry
                open={open() === index}
                onToggle={() => setOpen(open() === index ? undefined : index)}
                warn={about(role()).length > 0}
                summary={
                  <>
                    <span
                      ref={(element) => paint(element, 'background', () => swatch() ?? 'var(--color-edge)')}
                      class="size-2.5 shrink-0 rounded-full"
                    />
                    <span class="w-32 shrink-0 truncate font-mono text-label text-bright">{role().name || '…'}</span>
                    <span class="min-w-0 flex-1 truncate text-small text-muted">{role().description}</span>
                    <Show when={role().scope === 'local'}>
                      <span class="shrink-0 truncate text-small text-accent" title={roleFileOf(role())}>
                        only in {projectLabel(role().project)}
                      </span>
                    </Show>
                    <span class="shrink-0 font-mono text-meta text-muted">
                      <ToolsSummary tools={role().tools} />
                    </span>
                  </>
                }
              >
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Name" note={`Its file: ${roleFileOf({ ...role(), name: '<name>' })}.`}>
                    <Text label="Role name" mono value={role().name} onInput={(name) => set({ name })} />
                  </Field>
                  <Field label="Description">
                    <Text label="Description" value={role().description} onInput={(description) => set({ description })} />
                  </Field>
                  <Field
                    label="Color"
                    note="Its name in the Mode picker, and the message box's outline. None: the accent."
                    wide
                  >
                    <RoleColor prefs={props.prefs} value={role().color} onChange={(color) => set({ color })} />
                  </Field>
                  <Field label="Prompt" note="The system prompt the model gets." wide>
                    <textarea
                      aria-label="Prompt"
                      rows={6}
                      class="field w-full resize-y py-1.5 text-label leading-relaxed"
                      value={role().prompt}
                      onInput={(event) => set({ prompt: event.currentTarget.value })}
                    />
                  </Field>
                </div>

                <Sub title="Tools" note="Off: hidden from the model. Ask: you approve each call. Yes: runs at once." />
                <div class="flex flex-col divide-y divide-line rounded-ui border border-line">
                  <For each={ROLE_TOOLS}>
                    {(tool) => (
                      <LevelRow
                        label={tool.label}
                        name={tool.name}
                        value={role().tools[tool.name] ?? 'no'}
                        neverAsks={tool.name === 'ask'}
                        onChange={(level) => setDrafts('roles', index, 'tools', tool.name, level)}
                      />
                    )}
                  </For>
                  <For each={mcpNames(role())}>
                    {(server) => (
                      <LevelRow
                        label={`MCP: ${server}`}
                        name="every tool of this server"
                        value={role().mcps[server] ?? 'no'}
                        onChange={(level) => setDrafts('roles', index, 'mcps', server, level)}
                      />
                    )}
                  </For>
                </div>

                <Sub title="Command rules" note="Stricter, never looser. Globs, matched on whole words." />
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Ask first" note="One per line, even when commands run at once.">
                    <Lines label="Commands that ask first" placeholder="git push" value={role().bash_ask} onChange={(bash_ask) => set({ bash_ask })} />
                  </Field>
                  <Field label="Refuse" note="One per line.">
                    <Lines label="Commands refused" placeholder="rm -rf /" value={role().bash_deny} onChange={(bash_deny) => set({ bash_deny })} />
                  </Field>
                </div>

                <Sub title="Technical" />
                <div class="flex flex-col divide-y divide-line rounded-ui border border-line">
                  <Row label="Requires a sandbox" description="The session is locked while no sandbox is active">
                    <Toggle on={role().require_sandbox} label="Requires a sandbox" onChange={(require_sandbox) => set({ require_sandbox })} />
                  </Row>
                  <Row label="Keep thinking" description="Send the model's earlier reasoning back with each request">
                    <Toggle on={role().preserve_thinking} label="Keep thinking" onChange={(preserve_thinking) => set({ preserve_thinking })} />
                  </Row>
                  <Row label="Command time limit" description="Seconds a command may run; 0: none">
                    <NumberInput label="Command time limit" value={role().tool_timeout} onChange={(tool_timeout) => set({ tool_timeout })} />
                    <span class="text-small text-muted">s</span>
                  </Row>
                </div>

                <For each={about(role())}>{(problem) => <Problem text={problem.message} />}</For>
                <Remove
                  label="Remove"
                  extra={
                    <button type="button" class="button" onClick={() => add(role())}>
                      <Copy size={13} />
                      Duplicate
                    </button>
                  }
                  onClick={() => {
                    setOpen(undefined)
                    setDrafts('roles', roles().filter((_, at) => at !== index))
                  }}
                />
              </Entry>
            )
          }}
        </Index>
      </List>
      <AddButton label="Add a role" onClick={() => add()} />
    </MokaPage>
  )
}

/**
 * A role's color, as the accent is picked: none (the accent), one of the
 * accent colors as Appearance has them (adjusted there only), or its own,
 * picked or typed below the swatches. The role's file keeps the hex.
 */
function RoleColor(props: { prefs: Prefs; value: string; onChange: (color: string) => void }) {
  const swatches = (Object.keys(ACCENTS) as Accent[]).filter((name) => name !== 'custom')
  const current = () => props.value.toLowerCase()
  const hex = () => (/^#[0-9a-f]{6}$/.test(current()) ? current() : undefined)
  /** Not `#rrggbb` (empty, or a moka palette name such as WARNING): no color in mokaccino. */
  const none = () => !hex()
  const color = (name: Accent) => accentColor(props.prefs, name).toLowerCase()
  const preset = () => swatches.some((name) => color(name) === current())
  /** "Your color" is open: chosen, or its hex being typed (not valid yet). */
  const [editing, setEditing] = createSignal(untrack(() => !!hex() && !preset()))
  const own = () => editing() || (!!hex() && !preset())
  /** The last own color, so that leaving and coming back to "your color" keeps it. */
  let last = untrack(() => (own() ? props.value : ACCENTS.custom))
  const pick = (color: string) => {
    setEditing(false)
    props.onChange(color)
  }
  const ring = (on: boolean) =>
    `flex size-6 items-center justify-center rounded-full ring-offset-2 ring-offset-bg ${on ? 'ring-2 ring-bright' : 'hover:ring-1 hover:ring-edge'}`
  return (
    <div class="flex flex-col gap-2">
      <div role="radiogroup" aria-label="Role color" class="flex items-center gap-1.5">
        <button
          type="button"
          role="radio"
          aria-checked={none() && !own()}
          aria-label="None: the accent"
          title="None: the accent"
          class={`${ring(none() && !own())} border border-edge`}
          onClick={() => pick('')}
        >
          <Ban size={13} class="text-muted" />
        </button>
        <For each={swatches}>
          {(name) => (
            <button
              type="button"
              role="radio"
              aria-checked={current() === color(name)}
              aria-label={ACCENT_NAMES[name]}
              title={ACCENT_NAMES[name]}
              class={ring(current() === color(name))}
              ref={(element) => paint(element, 'background', () => color(name))}
              onClick={() => pick(color(name))}
            >
              <Show when={current() === color(name)}>
                <Check size={14} class="text-bg" stroke-width={3} />
              </Show>
            </button>
          )}
        </For>
        <button
          type="button"
          role="radio"
          aria-checked={own()}
          aria-label="Your color"
          title="Your color"
          class={`${ring(own())} ml-1.5`}
          ref={(element) => paint(element, 'background', () => (own() ? (hex() ?? 'var(--color-edge)') : last))}
          onClick={() => {
            if (own()) return
            setEditing(true)
            props.onChange(last)
          }}
        >
          <Show when={own()} fallback={<Plus size={14} class="text-bg" stroke-width={3} />}>
            <Check size={14} class="text-bg" stroke-width={3} />
          </Show>
        </button>
      </div>
      <Show when={none() && !own() && props.value}>
        <span class="text-meta text-muted">
          <span class="font-mono">{props.value}</span>: a color of moka's palette, shown by the terminal moka only.
        </span>
      </Show>
      <Show when={own()}>
        <div class="flex items-center gap-2">
          <span class="text-small text-muted">Your color</span>
          <input
            type="color"
            aria-label="Pick the role's own color"
            class="h-7 w-9 cursor-pointer rounded-ui border border-line bg-bg p-0.5"
            value={hex() ?? '#888888'}
            onInput={(event) => props.onChange((last = event.currentTarget.value))}
          />
          <input
            type="text"
            aria-label="Role color as hex"
            spellcheck={false}
            class={`field h-7 w-24 py-0 font-mono text-small ${hex() ? '' : 'border-failed!'}`}
            value={props.value}
            onInput={(event) => props.onChange((last = event.currentTarget.value.trim()))}
          />
        </div>
      </Show>
    </div>
  )
}

/** A role's tools at a glance: green when they run at once, orange when they ask; off ones are left out. */
function ToolsSummary(props: { tools: Record<string, ToolLevel> }) {
  /** `ask` never asks (moka does not confirm its questions): ask = yes. */
  const level = (name: string) => {
    const value = props.tools[name] ?? 'no'
    return name === 'ask' && value === 'ask' ? 'yes' : value
  }
  return (
    <For each={ROLE_TOOLS.filter((tool) => level(tool.name) !== 'no')}>
      {(tool) => (
        <span
          title={`${tool.name}: ${level(tool.name) === 'yes' ? 'runs' : 'asks'}`}
          class={`ml-1 ${level(tool.name) === 'yes' ? 'text-done' : 'text-doing'}`}
        >
          {tool.name}
        </span>
      )}
    </For>
  )
}

/**
 * A tool's level. `neverAsks`: a tool moka never asks approval for (its
 * questions to you): Off or Yes only, its `ask` shown as Yes.
 */
function LevelRow(props: {
  label: string
  name: string
  value: ToolLevel
  neverAsks?: boolean
  onChange: (level: ToolLevel) => void
}) {
  return (
    <div class="flex items-center gap-3 px-3 py-1.5">
      <span class="flex-1 text-label text-text">
        {props.label} <span class="font-mono text-meta text-muted">{props.name}</span>
      </span>
      <Segmented
        label={props.label}
        value={props.neverAsks && props.value === 'ask' ? 'yes' : props.value}
        options={props.neverAsks ? LEVEL_OPTIONS.filter((option) => option.value !== 'ask') : LEVEL_OPTIONS}
        onChange={(level) => props.onChange(level as ToolLevel)}
      />
    </div>
  )
}

export function Sub(props: { title: string; note?: string }) {
  return (
    <div class="flex items-baseline gap-2 pt-2">
      <span class="text-small font-medium text-bright">{props.title}</span>
      <Show when={props.note}>
        <span class="text-meta text-muted">{props.note}</span>
      </Show>
    </div>
  )
}

function NumberInput(props: { value: number; onChange: (value: number) => void; label: string; step?: number; width?: string }) {
  return (
    <input
      type="number"
      aria-label={props.label}
      step={props.step ?? 1}
      class={`field h-7 ${props.width ?? 'w-20'} text-right font-mono text-small`}
      value={props.value}
      onChange={(event) => {
        const value = event.currentTarget.valueAsNumber
        if (Number.isFinite(value)) props.onChange(value)
        else event.currentTarget.value = String(props.value)
      }}
    />
  )
}

// -- context ----------------------------------------------------------------

export function MokaContextPage(props: { onSaved: () => void }) {
  const values = () => (drafts.context ?? { ...CONTEXT_KEYS }) as ContextValues
  const set = (change: Partial<ContextValues>) => setDrafts('context', change)
  const flag = (key: keyof ContextValues, label: string, description: string) => (
    <Row label={label} description={description}>
      <Toggle on={values()[key] as boolean} label={label} onChange={(on) => set({ [key]: on })} />
    </Row>
  )
  const count = (key: keyof ContextValues, label: string, description: string, unit = '') => (
    <Row label={label} description={description}>
      <NumberInput label={label} value={values()[key] as number} onChange={(n) => set({ [key]: Math.max(0, n) })} />
      <Show when={unit}>
        <span class="w-6 text-small text-muted">{unit}</span>
      </Show>
    </Row>
  )
  /** A share of the context window, shown as a percentage. */
  const share = (key: keyof ContextValues, label: string, description: string) => (
    <Row label={label} description={description}>
      <NumberInput
        label={label}
        value={Math.round((values()[key] as number) * 100)}
        onChange={(n) => set({ [key]: Math.min(100, Math.max(0, n)) / 100 })}
      />
      <span class="w-6 text-small text-muted">%</span>
    </Row>
  )
  return (
    <MokaPage part="context" title="Context" note="What moka gives the model, and when it compacts the conversation." file="context.toml" onSaved={props.onSaved}>
      <Section title="Project instructions">
        {flag('agents_md', 'AGENTS.md', "Add the project's AGENTS.md to the system prompt")}
      </Section>
      <Section title="Compaction" note="Shares of the model's context window; 0: off.">
        {share('compact_at', 'Compact after a turn', 'When a turn ends above this')}
        {share('compact_stop_at', 'Compact during a turn', 'Pause a running turn above this, compact, carry on')}
        {share('compact_keep', 'Kept word for word', 'The newest turns, not summarized')}
        {flag('compact_filter_thoughts', 'Leave thinking out', "The summary does not read the model's reasoning")}
        {flag('compact_filter_tool_calls', 'Tool calls in one line', 'The summary reads each call, not its output')}
      </Section>
      <Section title="@ file picker">
        {count('max_files', 'Files listed', 'The most entries the picker lists')}
        {count('max_depth', 'Folder depth', 'How many folder levels it walks')}
        {flag('ignore_gitignore', 'Ignored files too', 'Also list what .gitignore hides')}
        {flag('ignore_dotfiles', 'Hide dot files', 'Leave out .env, .github/ and the like (.git/ always)')}
      </Section>
      <Section title="Images">{count('max_image_mb', 'Largest image', 'The biggest image a message can attach', 'MB')}</Section>
    </MokaPage>
  )
}

// -- MCP --------------------------------------------------------------------

export function MokaMcpPage(props: { onSaved: () => void }) {
  const [open, setOpen] = createSignal<number>()
  const servers = () => drafts.mcp ?? []
  const about = (name: string) =>
    mokaProblems('mcp')
      .filter((problem) => problem.message.includes(`[servers.${name}]`))
      .map((problem) => problem.message)
  const general = () => mokaProblems('mcp').filter((problem) => !/\[servers\.[^\]]+\]/.test(problem.message))
  const add = () => {
    const name = freeName('server', servers().map((server) => server.name))
    setDrafts('mcp', servers().length, { name, type: 'stdio', command: 'npx', args: ['-y', ''], rest: {} })
    setOpen(servers().length - 1)
  }
  return (
    <MokaPage part="mcp" title="MCP servers" note="Tools from MCP servers. A role sees a server's tools only when it allows them (Roles)." file="mcp.toml" onSaved={props.onSaved}>
      <List empty="No MCP server." count={servers().length}>
        <Index each={servers()}>
          {(server, index) => {
            const set = (change: Partial<McpEntry>) => setDrafts('mcp', index, change)
            return (
              <Entry
                open={open() === index}
                onToggle={() => setOpen(open() === index ? undefined : index)}
                warn={about(server().name).length > 0}
                summary={
                  <>
                    <span class="w-36 shrink-0 truncate font-mono text-label text-bright">{server().name || '…'}</span>
                    <span class="w-24 shrink-0 text-small text-text">{server().type === 'stdio' ? 'Local' : 'Remote'}</span>
                    <span class="min-w-0 flex-1 truncate font-mono text-small text-muted">
                      {server().type === 'stdio' ? [server().command, ...(server().args ?? [])].join(' ') : server().url}
                    </span>
                  </>
                }
              >
                <div class="grid grid-cols-2 gap-3">
                  <Field label="Name" note="Its tools are named <name>__<tool>.">
                    <Text label="MCP server name" mono value={server().name} onInput={(name) => set({ name })} />
                  </Field>
                  <Field label="Kind">
                    <Segmented
                      label="MCP server kind"
                      value={server().type}
                      options={[
                        { value: 'stdio', label: 'Local command' },
                        { value: 'http', label: 'Remote (HTTP)' },
                      ]}
                      onChange={(type) => set({ type: type as McpEntry['type'] })}
                    />
                  </Field>
                  <Show
                    when={server().type === 'stdio'}
                    fallback={
                      <>
                        <Field label="Address" wide>
                          <Text label="Address" mono placeholder="https://mcp.example.com/mcp" value={server().url} onInput={(url) => set({ url })} />
                        </Field>
                        <Field label="Headers" note="NAME = value, one per line; $NAME reads the environment." wide>
                          <Pairs label="Headers" placeholder="Authorization = Bearer $TOKEN" value={server().headers} onChange={(headers) => set({ headers })} />
                        </Field>
                      </>
                    }
                  >
                    <Field label="Command">
                      <Text label="Command" mono placeholder="npx" value={server().command} onInput={(command) => set({ command })} />
                    </Field>
                    <Field label="Arguments" note="One per line.">
                      <Lines label="Arguments" rows={2} placeholder="-y" value={server().args} onChange={(args) => set({ args })} />
                    </Field>
                    <Field label="Environment" note="NAME = value, one per line; $NAME reads the environment." wide>
                      <Pairs label="Environment" placeholder="API_TOKEN = $MCP_TOKEN" value={server().env} onChange={(env) => set({ env })} />
                    </Field>
                  </Show>
                  <Field label="Time limit" note="Seconds one tool call may take; empty: moka's default.">
                    <input
                      type="number"
                      aria-label="Time limit"
                      class="field h-8 w-28 font-mono text-small"
                      value={server().tool_timeout ?? ''}
                      onChange={(event) => {
                        const value = event.currentTarget.valueAsNumber
                        set({ tool_timeout: Number.isFinite(value) && value > 0 ? value : undefined })
                      }}
                    />
                  </Field>
                </div>
                <For each={about(server().name)}>{(text) => <Problem text={text} />}</For>
                <Remove
                  label="Remove"
                  onClick={() => {
                    setOpen(undefined)
                    setDrafts('mcp', servers().filter((_, at) => at !== index))
                  }}
                />
              </Entry>
            )
          }}
        </Index>
      </List>
      <For each={general()}>{(problem) => <Problem text={problem.message} />}</For>
      <AddButton label="Add an MCP server" onClick={add} />
    </MokaPage>
  )
}

export { load as loadMokaConfig }
