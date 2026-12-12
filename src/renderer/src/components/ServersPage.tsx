/**
 * Settings › Servers: where moka's models come from. The servers in a list,
 * the one picked beside it: its settings, saved alone, and the models it
 * offers (a filter for the hundreds a gateway lists). Each server has a
 * color: its name, its models.
 */
import { Plus, RefreshCw, Search, Star, Trash2, TriangleAlert } from 'lucide-solid'
import { createEffect, createMemo, createSignal, For, onMount, Show } from 'solid-js'
import { createStore, produce } from 'solid-js/store'
import { aboutServer, ACCENTS, SERVER_TYPES, withoutSection, type MokaStatus, type ServerEntry, type ServerType } from '../../../shared'
import { ago } from '../format'
import { clone, freeName, mokaProblems, saved, saveValue } from '../moka-config'
import { MokaPage } from './MokaPage'
import { Field, Lines, Problem, Text } from './ui/settings'
import { paint } from './ui/paint'

/**
 * The key a new server of a type is filled in with: the environment variable
 * its service's docs name, written out (a placeholder looked set when it was
 * not). A local or self-hosted server needs none.
 */
const KEY_NAMES: Partial<Record<ServerType, string>> = { deepseek: '$DEEPSEEK_API_KEY', openrouter: '$OPENROUTER_API_KEY' }
/** A new server's name, from its type. */
const BASE_NAMES: Record<ServerType, string> = { deepseek: 'deepseek', openrouter: 'openrouter', llamacpp: 'local', 'openai-compatible': 'server' }
/** Each saved server's color, in turn: its name, and its models below. */
const COLORS = [ACCENTS.blue, ACCENTS.orange, ACCENTS.green, ACCENTS.violet, ACCENTS.pink, ACCENTS.teal]

/** A server being edited: what it was opened as (`from`, null: a new one) and what it is now. */
interface Edit {
  /** Its name in the file; null: not saved yet. */
  origin: string | null
  from: ServerEntry | null
  entry: ServerEntry
  busy?: boolean
  error?: string
}

// Kept while the settings change pages (as the other moka pages' drafts are).
const [edits, setEdits] = createStore<Record<string, Edit>>({})
/** The server shown (`s:<name>` saved, `n:<n>` new), or the types to add one. */
const [picked, setPicked] = createSignal<string>()
let made = 0
/** What each type is, where a server is added. */
const ABOUT: Record<ServerType, string> = {
  deepseek: "DeepSeek's own API. Its key: $DEEPSEEK_API_KEY.",
  openrouter: "Many providers' models through one key: $OPENROUTER_API_KEY.",
  llamacpp: 'A llama.cpp server, on this machine by default (localhost:8080).',
  'openai-compatible': 'Any server that speaks the OpenAI API (an address ending in /v1).',
}
/** Past this many models, a filter over them. */
const FILTER_FROM = 12

/** A server edited and not saved (the settings' menu marks the page). */
export const serversEdited = (): boolean => Object.values(edits).some(changed)
function changed(edit: Edit | undefined): boolean {
  return !!edit && JSON.stringify(edit.entry) !== JSON.stringify(edit.from)
}

export function ServersPage(props: { onSaved: () => void; status: MokaStatus | undefined; checking: boolean; onCheck: () => void }) {
  // Fresh on opening the page; saving asks again too (the window's onMokaSaved).
  onMount(() => props.onCheck())
  const list = () => saved.servers ?? []
  const rows = createMemo(() => [...list().map((server) => `s:${server.name}`), ...Object.keys(edits).filter((key) => key.startsWith('n:'))])
  const savedOf = (key: string) => (key.startsWith('s:') ? list().find((server) => `s:${server.name}` === key) : undefined)
  const entryOf = (key: string) => edits[key]?.entry ?? savedOf(key)
  const colorOf = (name: string | undefined) => {
    const at = list().findIndex((server) => server.name === name)
    return at < 0 ? undefined : COLORS[at % COLORS.length]
  }
  const stateOf = (key: string) => props.status?.servers.find((one) => one.name === savedOf(key)?.name)
  const general = () => mokaProblems('servers').filter((problem) => !problem.section?.startsWith('servers.'))
  // A server gone (saved under another name, removed, read again): the first one, or the types when there is none.
  createEffect(() => {
    const now = picked()
    if (now === 'add' || (now && rows().includes(now))) return
    setPicked(rows()[0])
  })

  const change = (key: string, part: Partial<ServerEntry>) => {
    const server = savedOf(key)
    if (!edits[key] && server) setEdits(key, { origin: server.name, from: clone(server), entry: clone(server) })
    setEdits(key, 'entry', part)
  }
  const drop = (key: string) => setEdits(produce((all) => void delete all[key]))
  const add = (type: ServerType) => {
    const key = `n:${++made}`
    const taken = [...list().map((server) => server.name), ...Object.values(edits).map((edit) => edit.entry.name)]
    setEdits(key, { origin: null, from: null, entry: { name: freeName(BASE_NAMES[type], taken), type, api_key: KEY_NAMES[type], rest: {} } })
    setPicked(key)
  }
  /** Writes the file as read, with this one server changed, added or (`remove`) gone. */
  const save = async (key: string, remove = false) => {
    const edit = edits[key] ?? (savedOf(key) && { origin: savedOf(key)!.name, from: null, entry: clone(savedOf(key)!) })
    if (!edit) return
    const entry = clone(edit.entry)
    const next = clone(list()).filter((server) => !remove || server.name !== edit.origin)
    if (!remove) {
      if (!entry.name.trim()) return setEdits(key, 'error', 'A name first.')
      if (next.some((server) => server.name === entry.name && server.name !== edit.origin)) return setEdits(key, 'error', `${entry.name} is taken.`)
      const at = next.findIndex((server) => server.name === edit.origin)
      if (at < 0) next.push(entry)
      else next[at] = entry
    }
    if (edits[key]) setEdits(key, { busy: true, error: undefined })
    const failed = await saveValue('servers', next, props.onSaved)
    if (failed) return edits[key] ? setEdits(key, { busy: false, error: failed }) : undefined
    drop(key)
    setPicked(remove ? undefined : `s:${entry.name}`)
  }

  return (
    <MokaPage
      part="servers"
      title="Servers"
      note="Where the models come from. Keys are environment variables ($NAME)."
      file="servers.toml"
      onSaved={props.onSaved}
      bySelf
      actions={
        <button
          type="button"
          class="flex h-7 shrink-0 items-center gap-1.5 rounded-ui px-2 text-small text-muted hover:bg-hover hover:text-bright disabled:opacity-50"
          title="Ask each server for its models again (no prompt is sent)"
          disabled={props.checking}
          onClick={() => props.onCheck()}
        >
          <RefreshCw size={12} class={props.checking ? 'animate-spin' : ''} />
          {props.checking ? 'Checking…' : props.status?.checked ? `Checked ${ago(props.status.checked)}` : 'Check'}
        </button>
      }
    >
      <For each={general()}>{(problem) => <Problem text={problem.message} />}</For>
      <div class="grid min-h-[460px] grid-cols-[264px_minmax(0,1fr)] overflow-hidden rounded-box border border-line">
        <div class="flex min-w-0 flex-col border-r border-line bg-side/40">
          <div class="flex flex-col py-1" role="listbox" aria-label="Servers">
            <For each={rows()}>
              {(key) => (
                <ServerItem
                  server={entryOf(key)!}
                  color={colorOf(savedOf(key)?.name)}
                  state={stateOf(key)}
                  isNew={key.startsWith('n:')}
                  edited={changed(edits[key])}
                  problems={!!savedOf(key) && mokaProblems('servers').some((problem) => aboutServer(problem, savedOf(key)!.name))}
                  picked={picked() === key}
                  onPick={() => setPicked(key)}
                />
              )}
            </For>
          </div>
          <button
            type="button"
            class={`mx-2 mb-2 flex h-8 items-center gap-1.5 rounded-ui px-2 text-label hover:bg-hover hover:text-bright ${picked() === 'add' ? 'bg-hover text-bright' : 'text-muted'}`}
            onClick={() => setPicked('add')}
          >
            <Plus size={14} />
            Add a server
          </button>
        </div>
        <div class="min-w-0">
          <Show when={picked() !== 'add' && picked() && entryOf(picked()!) && picked()} keyed fallback={<Types empty={!rows().length} onPick={add} />}>
            {(key) => (
              <ServerDetail
                server={entryOf(key)!}
                edit={edits[key]}
                isNew={key.startsWith('n:')}
                gone={!!edits[key]?.origin && !savedOf(key)}
                drifted={!!edits[key]?.from && !!savedOf(key) && JSON.stringify(savedOf(key)) !== JSON.stringify(edits[key]?.from)}
                color={colorOf(savedOf(key)?.name)}
                state={stateOf(key)}
                checking={props.checking}
                models={(props.status?.models ?? []).filter((model) => !!savedOf(key) && model.server === savedOf(key)!.name)}
                problems={savedOf(key) ? mokaProblems('servers').filter((problem) => aboutServer(problem, savedOf(key)!.name)).map(withoutSection) : []}
                onChange={(part) => change(key, part)}
                onSave={() => void save(key)}
                onCancel={() => {
                  drop(key)
                  if (key.startsWith('n:')) setPicked(undefined)
                }}
                onRemove={() => (key.startsWith('n:') ? (drop(key), setPicked(undefined)) : void save(key, true))}
              />
            )}
          </Show>
        </div>
      </div>
    </MokaPage>
  )
}

/** A server in the list: its state dot and name, its type and what it offers under. */
function ServerItem(props: {
  server: ServerEntry
  color: string | undefined
  state: MokaStatus['servers'][number] | undefined
  isNew: boolean
  edited: boolean
  problems: boolean
  picked: boolean
  onPick: () => void
}) {
  const kind = () => SERVER_TYPES.find((known) => known.type === props.server.type) ?? SERVER_TYPES[3]
  return (
    <button
      type="button"
      role="option"
      aria-selected={props.picked}
      class={`mx-1 flex min-w-0 flex-col gap-0.5 rounded-ui px-3 py-1.5 text-left ${props.picked ? 'bg-hover' : 'hover:bg-raised'}`}
      onClick={() => props.onPick()}
    >
      <span class="flex min-w-0 items-center gap-2">
        <Dot state={props.state} isNew={props.isNew} />
        <span class="min-w-0 truncate font-mono text-label text-bright" ref={(element) => paint(element, 'color', () => props.color)}>
          {props.server.name || '…'}
        </span>
        <Show when={props.edited}>
          <span class="size-1.5 shrink-0 rounded-full bg-accent" title={props.isNew ? 'Not saved yet' : 'Edited, not saved'} />
        </Show>
        <Show when={props.problems}>
          <TriangleAlert size={12} class="shrink-0 text-failed" aria-label="moka found problems" />
        </Show>
      </span>
      <span class="truncate pl-4 text-small text-muted">
        {kind().label}
        <Show when={!props.isNew && props.state}>
          {(state) => <span class={state().reachable ? '' : 'text-failed'}> · {state().reachable ? `${state().models} model${state().models === 1 ? '' : 's'}` : (state().error ?? 'no answer')}</span>}
        </Show>
      </span>
    </button>
  )
}

function Dot(props: { state: MokaStatus['servers'][number] | undefined; isNew: boolean }) {
  return (
    <span
      class={`size-2 shrink-0 rounded-full ${props.isNew || !props.state ? 'bg-muted/40' : props.state.reachable ? 'bg-done' : 'bg-failed'}`}
      aria-hidden="true"
    />
  )
}

/** Where a server is added: its type first, each said in a line. */
function Types(props: { empty: boolean; onPick: (type: ServerType) => void }) {
  return (
    <div class="flex flex-col gap-3 p-5">
      <div>
        <h3 class="text-label font-medium text-bright">Add a server</h3>
        <p class="text-small text-muted">{props.empty ? 'moka needs one to reach a model. ' : ''}Its type first; the rest is filled in, to check.</p>
      </div>
      <div class="grid grid-cols-2 gap-2">
        <For each={SERVER_TYPES}>
          {(known) => (
            <button
              type="button"
              class="flex flex-col gap-1 rounded-box border border-line px-4 py-3 text-left hover:border-edge hover:bg-raised"
              onClick={() => props.onPick(known.type)}
            >
              <span class="text-label font-medium text-bright">{known.label}</span>
              <span class="text-small text-muted">{ABOUT[known.type]}</span>
            </button>
          )}
        </For>
      </div>
    </div>
  )
}

/** The server picked: its settings (saved alone), then its models. */
function ServerDetail(props: {
  server: ServerEntry
  edit: Edit | undefined
  isNew: boolean
  gone: boolean
  drifted: boolean
  color: string | undefined
  state: MokaStatus['servers'][number] | undefined
  checking: boolean
  models: MokaStatus['models']
  problems: string[]
  onChange: (change: Partial<ServerEntry>) => void
  onSave: () => void
  onCancel: () => void
  onRemove: () => void
}) {
  const [confirming, setConfirming] = createSignal(false)
  const kind = () => SERVER_TYPES.find((known) => known.type === props.server.type) ?? SERVER_TYPES[3]
  const fixed = () => ('fixedUrl' in kind() ? (kind() as { fixedUrl: string }).fixedUrl : undefined)
  const fallbackUrl = () => ('defaultUrl' in kind() ? (kind() as { defaultUrl: string }).defaultUrl : 'https://…/v1')
  const literal = () => !!props.server.api_key && !props.server.api_key.startsWith('$')
  const dirty = () => props.isNew || changed(props.edit)
  return (
    <div class="flex flex-col">
      <form
        class="flex flex-col gap-3 border-b border-line p-5"
        onSubmit={(event) => {
          event.preventDefault()
          if (dirty()) props.onSave()
        }}
      >
        <div class="flex min-w-0 items-center gap-2.5">
          <Dot state={props.state} isNew={props.isNew} />
          <span class="min-w-0 truncate font-mono text-[17px] text-bright" ref={(element) => paint(element, 'color', () => props.color)}>
            {props.server.name || '…'}
          </span>
          <span class="shrink-0 text-small text-muted">{kind().label}</span>
          <span class="min-w-0 flex-1 truncate text-right text-small" title={props.state?.error}>
            <Show when={!props.isNew} fallback={<span class="text-muted">not saved yet</span>}>
              <Show when={props.state} fallback={<span class="text-muted">{props.checking ? 'checking…' : ''}</span>}>
                {(state) => <span class={state().reachable ? 'text-done' : 'text-failed'}>{state().reachable ? 'reachable' : (state().error ?? 'no answer')}</span>}
              </Show>
            </Show>
          </span>
        </div>
        <div class="grid grid-cols-2 gap-x-4 gap-y-3">
          <Field label="Name">
            <Text label="Server name" mono value={props.server.name} onInput={(name) => props.onChange({ name })} />
          </Field>
          <Field label="Type">
            <select
              aria-label="Server type"
              class="field h-8 w-full"
              value={props.server.type}
              onChange={(event) => {
                const type = event.currentTarget.value as ServerType
                // The key still the one filled in for the old type (or none): the new type's.
                const key = props.server.api_key
                props.onChange({ type, ...(!key || key === KEY_NAMES[props.server.type] ? { api_key: KEY_NAMES[type] } : {}) })
              }}
            >
              <For each={SERVER_TYPES}>{(known) => <option value={known.type}>{known.label}</option>}</For>
            </select>
          </Field>
          <Field label="Address">
            <Show when={!fixed()} fallback={<span class="flex h-8 items-center truncate font-mono text-small text-muted">{fixed()}</span>}>
              <Text label="Address" mono placeholder={fallbackUrl()} value={props.server.base_url} onInput={(base_url) => props.onChange({ base_url: base_url || undefined })} />
            </Show>
          </Field>
          <Field label="API key" note={literal() ? 'Written in the file as is: $NAME keeps it out.' : undefined}>
            <Text label="API key" mono secret={literal()} placeholder="none" value={props.server.api_key} onInput={(api_key) => props.onChange({ api_key: api_key || undefined })} />
          </Field>
          <Show when={props.server.type === 'openrouter'}>
            <Field label="Models offered (one per line)">
              <Lines label="Models" placeholder="deepseek/deepseek-v4-flash" value={props.server.models} onChange={(models) => props.onChange({ models })} />
            </Field>
            <Field label="Providers, in order">
              <Lines label="Providers" placeholder="deepseek" value={props.server.providers} onChange={(providers) => props.onChange({ providers })} />
            </Field>
          </Show>
        </div>
        <For each={props.problems}>{(text) => <Problem text={text} />}</For>
        <Show when={props.drifted || props.gone}>
          <p class="text-small text-attention">
            {props.gone ? 'Removed from the file meanwhile: Save adds it back.' : 'Changed in the file meanwhile: Save writes yours over it.'}
          </p>
        </Show>
        <div class="flex items-center gap-2 pt-1">
          <Show
            when={confirming()}
            fallback={
              <button
                type="button"
                class="button text-muted hover:text-failed"
                disabled={props.edit?.busy}
                onClick={() => (props.isNew ? props.onRemove() : setConfirming(true))}
              >
                <Trash2 size={13} />
                Remove
              </button>
            }
          >
            <span class="text-small text-failed">Remove {props.edit?.origin ?? props.server.name} from the file?</span>
            <button type="button" class="button text-failed" onClick={() => props.onRemove()}>
              Remove
            </button>
            <button type="button" class="button" onClick={() => setConfirming(false)}>
              Keep
            </button>
          </Show>
          <span class="min-w-0 flex-1 truncate text-right text-small text-failed" role={props.edit?.error ? 'alert' : undefined}>
            {props.edit?.error}
          </span>
          <Show when={dirty()}>
            <button type="button" class="button" onClick={() => props.onCancel()}>
              Cancel
            </button>
            <button type="submit" class="button-primary" disabled={props.edit?.busy}>
              {props.edit?.busy ? 'Saving…' : props.isNew ? 'Add' : 'Save'}
            </button>
          </Show>
        </div>
      </form>
      <Models models={props.models} color={props.color} isNew={props.isNew} state={props.state} />
    </div>
  )
}

/** What a saved server offers (a session's picker): a filter past a dozen, a scroll past a screen. */
function Models(props: { models: MokaStatus['models']; color: string | undefined; isNew: boolean; state: MokaStatus['servers'][number] | undefined }) {
  const [filter, setFilter] = createSignal('')
  const shown = createMemo(() => {
    const words = filter().toLowerCase().split(/\s+/).filter(Boolean)
    return props.models.filter((model) => words.every((word) => model.name.toLowerCase().includes(word)))
  })
  return (
    <section class="flex flex-col gap-2 p-5">
      <div class="flex h-7 items-center gap-2">
        <h3 class="text-label font-medium text-bright">Models</h3>
        <span class="text-small text-muted">
          {filter() ? `${shown().length} of ${props.models.length}` : props.models.length || ''}
        </span>
        <span class="flex-1" />
        <Show when={props.models.length > FILTER_FROM}>
          <label class="flex h-7 w-56 items-center gap-1.5 rounded-ui border border-line px-2 focus-within:border-edge">
            <Search size={12} class="shrink-0 text-muted" />
            <input
              aria-label="Filter the models"
              class="min-w-0 flex-1 bg-transparent font-mono text-small outline-none"
              placeholder="Filter"
              spellcheck={false}
              value={filter()}
              onInput={(event) => setFilter(event.currentTarget.value)}
            />
          </label>
        </Show>
      </div>
      <Show
        when={props.models.length}
        fallback={
          <p class="text-small text-muted">
            {props.isNew ? 'Saved servers only: add it to see what it offers.' : props.state && !props.state.reachable ? 'None: it does not answer.' : 'None listed.'}
          </p>
        }
      >
        <div class="grid max-h-[420px] grid-cols-[repeat(auto-fill,minmax(240px,1fr))] content-start gap-x-4 overflow-y-auto" role="list" aria-label="Models">
          <For each={shown()}>
            {(model) => (
              <span
                role="listitem"
                class="flex h-7 min-w-0 items-center gap-1.5 rounded-ui px-2 font-mono text-small hover:bg-raised"
                title={model.default ? `${model.name} (moka's default)` : model.name}
                ref={(element) => paint(element, 'color', () => props.color)}
              >
                <Show when={model.default}>
                  <Star size={11} class="shrink-0" fill="currentColor" />
                </Show>
                <span class="min-w-0 truncate">{model.name}</span>
              </span>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}
