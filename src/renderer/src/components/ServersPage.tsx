/**
 * Settings › Servers: where moka's models come from. Each server is edited
 * and saved alone (its row folds once saved); what the saved servers offer
 * is listed under them, in each server's color.
 */
import { ChevronRight, Plus, RefreshCw, Trash2, TriangleAlert } from 'lucide-solid'
import { createMemo, createSignal, For, onMount, Show } from 'solid-js'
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
const [open, setOpen] = createSignal<string>()
let made = 0

/** A server edited and not saved (the settings' menu marks the page). */
export const serversEdited = (): boolean => Object.values(edits).some(changed)
function changed(edit: Edit | undefined): boolean {
  return !!edit && JSON.stringify(edit.entry) !== JSON.stringify(edit.from)
}

export function ServersPage(props: { onSaved: () => void; status: MokaStatus | undefined; checking: boolean; onCheck: () => void }) {
  // Fresh on opening the page; saving asks again too (the window's onMokaSaved).
  onMount(() => props.onCheck())
  const list = () => saved.servers ?? []
  /** The rows: the saved servers, then the new ones. */
  const rows = createMemo(() => [
    ...list().map((server) => `s:${server.name}`),
    ...Object.keys(edits).filter((key) => key.startsWith('n:')),
  ])
  const savedOf = (key: string) => (key.startsWith('s:') ? list().find((server) => `s:${server.name}` === key) : undefined)
  const colorOf = (name: string) => {
    const at = list().findIndex((server) => server.name === name)
    return at < 0 ? undefined : COLORS[at % COLORS.length]
  }
  const general = () => mokaProblems('servers').filter((problem) => !problem.section?.startsWith('servers.'))

  const toggle = (key: string) => {
    const now = open()
    if (now && !changed(edits[now])) setEdits(produce((all) => void delete all[now]))
    if (now === key) return setOpen(undefined)
    const server = savedOf(key)
    if (!edits[key] && server) setEdits(key, { origin: server.name, from: clone(server), entry: clone(server) })
    setOpen(key)
  }
  const drop = (key: string) => {
    setEdits(produce((all) => void delete all[key]))
    if (open() === key) setOpen(undefined)
  }
  const add = (type: ServerType) => {
    const key = `n:${++made}`
    const taken = [...list().map((server) => server.name), ...Object.values(edits).map((edit) => edit.entry.name)]
    setEdits(key, { origin: null, from: null, entry: { name: freeName(BASE_NAMES[type], taken), type, api_key: KEY_NAMES[type], rest: {} } })
    toggle(key)
  }
  /** Writes the file as read, with this one server changed, added or (`remove`) gone. */
  const save = async (key: string, remove = false) => {
    const edit = edits[key]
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
    setEdits(key, { busy: true, error: undefined })
    const failed = await saveValue('servers', next, props.onSaved)
    if (failed) return setEdits(key, { busy: false, error: failed })
    drop(key)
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
      <div class="overflow-hidden rounded-box border border-line">
        <Show when={rows().length} fallback={<p class="px-4 py-3 text-label text-muted">No server yet: moka needs one to reach a model.</p>}>
          <For each={rows()}>
            {(key) => (
              <ServerRow
                rowKey={key}
                server={edits[key]?.entry ?? savedOf(key)!}
                edit={edits[key]}
                gone={!!edits[key]?.origin && !savedOf(key)}
                drifted={!!edits[key]?.from && !!savedOf(key) && JSON.stringify(savedOf(key)) !== JSON.stringify(edits[key]?.from)}
                color={colorOf(savedOf(key)?.name ?? '')}
                state={props.status?.servers.find((one) => one.name === savedOf(key)?.name)}
                checking={props.checking}
                problems={savedOf(key) ? mokaProblems('servers').filter((problem) => aboutServer(problem, savedOf(key)!.name)).map(withoutSection) : []}
                open={open() === key}
                onToggle={() => toggle(key)}
                onChange={(change) => setEdits(key, 'entry', change)}
                onSave={() => void save(key)}
                onCancel={() => drop(key)}
                onRemove={() => (edits[key]?.origin ? void save(key, true) : drop(key))}
              />
            )}
          </For>
        </Show>
      </div>
      <div class="-mt-2 flex flex-wrap items-center gap-1">
        <span class="mr-1 text-small text-muted">Add</span>
        <For each={SERVER_TYPES}>
          {(known) => (
            <button
              type="button"
              class="flex h-7 items-center gap-1 rounded-ui px-2 text-small text-text hover:bg-hover hover:text-bright"
              onClick={() => add(known.type)}
            >
              <Plus size={12} />
              {known.label}
            </button>
          )}
        </For>
      </div>
      <Models status={props.status} colorOf={colorOf} />
    </MokaPage>
  )
}

function ServerRow(props: {
  rowKey: string
  server: ServerEntry
  edit: Edit | undefined
  gone: boolean
  drifted: boolean
  color: string | undefined
  state: MokaStatus['servers'][number] | undefined
  checking: boolean
  problems: string[]
  open: boolean
  onToggle: () => void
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
  const isNew = () => props.edit?.origin === null
  const dirty = () => changed(props.edit)
  const dot = () => (isNew() || !props.state ? 'bg-muted/40' : props.state.reachable ? 'bg-done' : 'bg-failed')
  return (
    <div class="border-line not-first:border-t">
      <button
        type="button"
        aria-expanded={props.open}
        class={`flex h-10 w-full min-w-0 items-center gap-2.5 px-4 text-left hover:bg-hover ${props.open ? 'bg-raised' : ''}`}
        onClick={() => props.onToggle()}
      >
        <span class={`size-2 shrink-0 rounded-full ${dot()}`} aria-hidden="true" />
        <span class="min-w-0 truncate font-mono text-label text-bright" ref={(element) => paint(element, 'color', () => props.color)}>
          {props.server.name || '…'}
        </span>
        <span class="shrink-0 text-small text-muted">{kind().label}</span>
        <span class="min-w-0 flex-1" />
        <Show when={dirty()}>
          <span class="shrink-0 text-small text-accent">{isNew() ? 'new' : 'edited'}</span>
        </Show>
        <span class="min-w-0 shrink truncate text-right text-small" title={props.state?.error}>
          <Show when={!isNew()} fallback={<span class="text-muted">not saved</span>}>
            <Show when={props.state} fallback={<span class="text-muted">{props.checking ? 'checking…' : ''}</span>}>
              {(state) => (
                <span class={state().reachable ? 'text-muted' : 'text-failed'}>
                  {state().reachable ? `${state().models} model${state().models === 1 ? '' : 's'}` : (state().error ?? 'no answer')}
                </span>
              )}
            </Show>
          </Show>
        </span>
        <Show when={props.problems.length}>
          <TriangleAlert size={13} class="shrink-0 text-failed" aria-label="moka found problems" />
        </Show>
        <ChevronRight size={14} class={`shrink-0 text-muted transition-transform ${props.open ? 'rotate-90' : ''}`} />
      </button>
      <Show when={props.open}>
        <form
          class="flex flex-col gap-3 bg-raised/40 px-4 pt-2 pb-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (dirty()) props.onSave()
          }}
        >
          <div class="grid grid-cols-2 gap-3">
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
              <Field label="Models (one per line)">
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
          <div class="flex items-center gap-2">
            <Show
              when={confirming()}
              fallback={
                <button type="button" class="button text-muted hover:text-failed" onClick={() => (isNew() ? props.onRemove() : setConfirming(true))}>
                  <Trash2 size={13} />
                  Remove
                </button>
              }
            >
              <span class="text-small text-failed">Remove {props.edit?.origin} from the file?</span>
              <button type="button" class="button text-failed" disabled={props.edit?.busy} onClick={() => props.onRemove()}>
                Remove
              </button>
              <button type="button" class="button" onClick={() => setConfirming(false)}>
                Keep
              </button>
            </Show>
            <span class="min-w-0 flex-1 truncate text-right text-small text-failed" role={props.edit?.error ? 'alert' : undefined}>
              {props.edit?.error}
            </span>
            <button type="button" class="button" onClick={() => props.onCancel()}>
              {dirty() ? 'Cancel' : 'Close'}
            </button>
            <button type="submit" class="button-primary" disabled={!dirty() || props.edit?.busy}>
              {props.edit?.busy ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Show>
    </div>
  )
}

/** What the saved servers offer now (what a session can pick), by server, in its color. */
function Models(props: { status: MokaStatus | undefined; colorOf: (server: string) => string | undefined }) {
  const groups = createMemo(() => {
    const by = new Map<string, MokaStatus['models']>()
    for (const model of props.status?.models ?? []) by.set(model.server, [...(by.get(model.server) ?? []), model])
    return [...by]
  })
  return (
    <section class="flex flex-col gap-2">
      <div class="flex items-baseline gap-2">
        <h3 class="text-label font-medium text-bright">Models</h3>
        <span class="text-small text-muted">{props.status ? `${props.status.models.length}: what a session can pick` : 'Checking…'}</span>
      </div>
      <Show when={groups().length} fallback={<p class="text-label text-muted">{props.status ? 'None: no saved server lists one.' : ''}</p>}>
        <div class="flex flex-col gap-2">
          <For each={groups()}>
            {([server, models]) => (
              <div class="flex min-w-0 items-start gap-3">
                <span class="w-28 shrink-0 truncate pt-0.5 font-mono text-small text-muted" title={server}>
                  {server}
                </span>
                <div class="flex min-w-0 flex-1 flex-wrap gap-1.5">
                  <For each={models}>
                    {(model) => (
                      <span
                        class="max-w-full truncate rounded-ui border px-1.5 py-0.5 font-mono text-small"
                        title={model.default ? `${model.name} (moka's default)` : model.name}
                        ref={(element) => paintChip(element, () => props.colorOf(server))}
                      >
                        {model.default ? '★ ' : ''}
                        {model.name}
                      </span>
                    )}
                  </For>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </section>
  )
}

/** A model's chip in its server's color: the text, a faint border and fill. */
function paintChip(element: HTMLElement, color: () => string | undefined): void {
  const tone = () => color() ?? 'var(--color-muted)'
  paint(element, 'color', tone)
  paint(element, 'border-color', () => `color-mix(in srgb, ${tone()} 35%, transparent)`)
  paint(element, 'background', () => `color-mix(in srgb, ${tone()} 8%, transparent)`)
}
