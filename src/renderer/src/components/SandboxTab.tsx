/**
 * One sandbox, edited in its tab (FOUNDATIONAL_DECISIONS.md, 2026-12-13,
 * "Sandboxes: one list, one editor"): the Sandboxes panel lists them, a
 * click opens one here. Its line (what it is, its image, Save), then its
 * settings or its files as text (the same unsaved changes), then the
 * agent, asked about it. Saved alone; the others stay as on disk.
 */
import { Check, Ellipsis, Hammer, LoaderCircle, Plus, Shield, Sparkles, TriangleAlert, X } from 'lucide-solid'
import { createEffect, createSignal, For, Index, Match, onCleanup, onMount, Show, Switch, untrack, type JSX } from 'solid-js'
import { createStore, produce, reconcile, unwrap } from 'solid-js/store'
import {
  SANDBOX_TYPES,
  accessArgs,
  defaultBaseArgs,
  readAccess,
  sandboxData,
  sandboxFromText,
  sandboxKeysText,
  type Access,
  type AccessPath,
  type Project,
  type SandboxEntry,
  type SandboxMachine,
  type SandboxType,
  type SessionInfo,
} from '../../../shared'
import { BUILD_FILE_NAMES, buildCommand, buildStarter, isContainer, sandboxCommand, sandboxPicture, shellLine } from '../../../core/sandbox-view'
import { api } from '../api'
import { clone, entryFile, freeName, load, loaded, mokaProblems, saved } from '../moka-config'
import { ask as confirm, errorText } from '../notices'
import { builds, buildKey } from '../sandbox-builds'
import {
  editSandbox,
  holdSandbox,
  newSandbox as newSandboxOf,
  removeSandbox,
  revertSandbox,
  sandboxBusy,
  sandboxDirty,
  sandboxDraft,
  sandboxError,
  sandboxHeld,
  sandboxId,
  sandboxStale,
  saveSandbox,
  savedSandbox,
} from '../sandbox-edits'
import { ContextMenu } from './ContextMenu'
import { TextEditor } from './TextEditor'
import { Field, Text, Toggle } from './ui/settings'

const TYPE_NOTES: Record<SandboxType, string> = {
  bubblewrap: "This machine's own programs, read-only; no image to build. Linux only.",
  podman: 'A container from an image you build (rootless by default).',
  docker: 'A container from an image you build.',
}

// -- the machines: their backends and images --------------------------------

/** What each machine said, or is saying. */
type Asked = SandboxMachine | { loading: true }
const [machines, setMachines] = createStore<Record<string, Asked>>({})

/** Asks `host` which backends it has and which images are built; `quiet`: what it said stays shown meanwhile. */
export function askMachine(host: string, quiet = false): void {
  if (!quiet || !machines[host]) setMachines(host, { loading: true })
  api
    .sandboxMachine(host)
    .then((machine) => setMachines(host, reconcile(machine)))
    .catch((failure: Error) =>
      setMachines(host, { backends: { bubblewrap: false, podman: false, docker: false }, images: {}, error: errorText(failure) }),
    )
}

/** Asks again every machine already asked (an image may have been built: the agent of a setup session). */
export function askMachinesAgain(): void {
  for (const host of Object.keys(machines)) askMachine(host, true)
}

const machineOf = (host: string): SandboxMachine | undefined => {
  const said = machines[host]
  return said && !('loading' in said) && !said.error ? said : undefined
}

const machineName = (host: string): string => (host === 'local' ? 'This machine' : host)

/** Its image on each machine that answered: built (true), not (false), pulled as it is (null). */
function imagesOf(sandbox: SandboxEntry, hosts: string[]): { host: string; built: boolean | null }[] {
  return hosts.flatMap((host) => {
    const machine = machineOf(host)
    if (!machine || !(sandbox.name in machine.images)) return []
    return [{ host, built: machine.images[sandbox.name] ?? null }]
  })
}

/** The backend a new sandbox starts with: the first installed here, bubblewrap first. */
function firstBackend(): SandboxType {
  const here = machineOf('local')
  return (here && SANDBOX_TYPES.find((type) => here.backends[type])) || 'bubblewrap'
}

// -- new ones and copies ----------------------------------------------------

/** A new sandbox under a free name, of the first backend this machine has. */
export function blankSandbox(): SandboxEntry {
  const name = freeName('box', (saved.sandboxes ?? []).map((one) => one.name))
  return withType({ name, scope: 'global', type: 'bubblewrap', description: '', network: false, image: '', dockerfile: '', run_args: [], instructions: '', rest: {} }, firstBackend())
}

/** `sandbox` as `type`: a container gets an image of its own and a build file to start from. */
function withType(sandbox: SandboxEntry, type: SandboxType): SandboxEntry {
  const changed = { ...clone(sandbox), type }
  if (isContainer(type)) {
    changed.image ||= `moka-${sandbox.name}`
    changed.dockerfile ||= `${sandbox.name}.${BUILD_FILE_NAMES[type]}`
    if (changed.build === undefined && sandbox.type === 'bubblewrap') changed.build = buildStarter(sandbox.name)
  }
  return changed
}

/** A copy under a free name; a container gets its own image and build file (the same text), so building one never replaces the other's. */
function duplicate(sandbox: SandboxEntry): SandboxEntry {
  const name = freeName(`${sandbox.name}-copy`, (saved.sandboxes ?? []).map((one) => one.name))
  const copy: SandboxEntry = { ...clone(unwrap(sandbox)), name, scope: 'global' }
  delete copy.project
  if (isContainer(copy.type) && copy.dockerfile) {
    copy.image = `moka-${name}`
    copy.dockerfile = `${name}.${BUILD_FILE_NAMES[copy.type]}`
    copy.build ??= buildStarter(name)
  }
  return copy
}

/** The command that builds its image on `host`, as a shell line; none: nothing to build, or the folder unknown. */
export function buildLine(sandbox: SandboxEntry, host: string): string | undefined {
  const folder = host === 'local' ? loaded()?.folder : machineOf(host)?.folder
  if (!folder) return undefined
  const relative = sandbox.scope === 'global' ? 'sandboxes' : `projects/${sandbox.project}/sandboxes`
  const argv = buildCommand(sandbox, `${folder}/${relative}`)
  return argv && shellLine(argv)
}

// -- the tab ----------------------------------------------------------------

type View = 'settings' | 'file' | 'build'

export function SandboxTab(props: {
  id: string
  /** The project on screen: its machine builds, its sessions start the agent. */
  project: Project
  /** Every machine of the projects (`local` first). */
  hosts: string[]
  sessions: SessionInfo[]
  /** Whether a setup session can start on `host`. */
  canAgent: (host: string) => boolean
  /** A setup session on `host` about `sandbox` (a new one: none), sent `text` at once. */
  onAsk: (host: string, sandbox: string | undefined, text: string) => void
  onSaved: () => void
  /**
   * Saved under another id (renamed, or new): the tab `from` follows. The
   * ids are given, not read from the props: the tab may show another
   * sandbox by the time a save ends.
   */
  onMoved: (from: string, to: string) => void
  /** Removed: its tab goes. */
  onGone: (id: string) => void
  /** Opens another sandbox's tab (a copy made). */
  onOpen: (id: string) => void
  /** Builds its image on `host`, out of sight. */
  onBuild: (sandbox: SandboxEntry, host: string) => void
  /** Shows a build's terminal as a tab. */
  onShowBuild: (key: string) => void
  /** The agent's field has the focus (a new sandbox, described to the agent). */
  askFirst?: boolean
}) {
  const sandbox = () => sandboxDraft(props.id)
  const [view, setView] = createSignal<View>('settings')
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  const host = () => props.project.host
  onMount(() => {
    void load()
    for (const one of props.hosts) if (!machines[one] || 'error' in (machines[one] as object)) askMachine(one)
  })
  // A new one the agent was asked to make, saved by it under its name: this tab becomes that sandbox's.
  let askedToMake = false
  createEffect(() => {
    const now = sandbox()
    if (!askedToMake || !props.id.startsWith('new:') || !now) return
    const made = saved.sandboxes?.find((one) => one.name === now.name)
    if (!made) return
    const id = props.id
    revertSandbox(id)
    props.onMoved(id, sandboxId(made))
  })
  const set = (change: Partial<SandboxEntry>) => editSandbox(props.id, change)
  const save = async () => {
    const id = props.id
    const done = await saveSandbox(id, props.onSaved)
    if (done.id && done.id !== id) props.onMoved(id, done.id)
  }
  return (
    <Show
      when={sandbox()}
      fallback={<p class="p-8 text-label text-muted">{saved.sandboxes ? 'This sandbox is gone (removed, or renamed on disk).' : "Reading moka's config…"}</p>}
    >
      {(now) => {
        const container = () => isContainer(now().type)
        const images = () => imagesOf(now(), props.hosts)
        const users = () => props.sessions.filter((session) => session.settings.sandbox === now().name)
        const problems = () => mokaProblems('sandboxes').filter((problem) => problem.file === entryFile('sandboxes', now()))
        /** Its build file sits next to its file: edited here as text. */
        const buildHere = () => container() && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(now().dockerfile)
        createEffect(() => view() === 'build' && !buildHere() && setView('settings'))
        const isNew = () => !savedSandbox(props.id)
        const build = () => builds[buildKey(props.id, host())]
        return (
          <div class="flex min-h-0 flex-1 flex-col">
            {/* Its line: what it is, its image, Save. */}
            <div class="flex shrink-0 flex-col gap-1.5 border-b border-line px-6 pt-4 pb-3">
              <div class="flex min-w-0 items-center gap-2">
                <Shield size={16} class="shrink-0 text-done" />
                <span class="min-w-0 truncate font-mono text-ui text-bright">{now().name || '…'}</span>
                <Chip>{now().type}</Chip>
                <Chip tone={now().network ? 'text-doing' : undefined}>{now().network ? 'network' : 'offline'}</Chip>
                <Show when={container()}>
                  <ImageState
                    sandbox={now()}
                    images={images()}
                    build={build()}
                    onShow={() => props.onShowBuild(buildKey(props.id, host()))}
                  />
                </Show>
                <Show when={now().scope === 'local'}>
                  <Chip title={loaded()?.sandboxFiles[entryFile('sandboxes', now())]?.projectPath}>this project's</Chip>
                </Show>
                <span class="flex-1" />
                <Show when={sandboxDirty(props.id)}>
                  <button type="button" class="button h-7" disabled={sandboxBusy(props.id)} onClick={() => revertSandbox(props.id)}>
                    {isNew() ? 'Discard' : 'Revert'}
                  </button>
                  <button
                    type="button"
                    class="button-primary h-7"
                    disabled={sandboxBusy(props.id) || !!sandboxHeld(props.id)}
                    title={sandboxHeld(props.id)}
                    onClick={() => void save()}
                  >
                    {sandboxBusy(props.id) ? 'Saving…' : sandboxStale(props.id) ? 'Save over' : 'Save'}
                  </button>
                </Show>
                <button
                  type="button"
                  class="flex size-7 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
                  aria-label={`More for ${now().name}`}
                  aria-haspopup="menu"
                  onClick={(event) => {
                    const box = event.currentTarget.getBoundingClientRect()
                    setMenu({ x: box.right - 180, y: box.bottom + 4 })
                  }}
                >
                  <Ellipsis size={15} />
                </button>
              </div>
              <div class="flex min-w-0 items-center gap-3 pl-6 text-small text-muted">
                <span class="min-w-0 truncate">{now().description || TYPE_NOTES[now().type]}</span>
                <span class="flex-1" />
                <span class="shrink-0" title={users().map((session) => session.title || 'New session').join('\n')}>
                  {users().length ? `${users().length} ${users().length === 1 ? 'session' : 'sessions'} on it` : 'No session on it'}
                  <Show when={users().some((session) => session.stale)}>
                    <span class="text-attention"> · restart to apply</span>
                  </Show>
                </span>
              </div>
              <Show when={sandboxStale(props.id)}>
                <p role="alert" class="pl-6 text-small text-attention">Changed on disk meanwhile: Revert takes it, Save over writes yours.</p>
              </Show>
              <Show when={sandboxError(props.id)}>{(error) => <p role="alert" class="pl-6 text-small text-failed">{error()}</p>}</Show>
              <For each={problems()}>{(problem) => <p class="pl-6 text-small text-failed">{problem.message}</p>}</For>
            </div>
            <div role="tablist" aria-label="View" class="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-5 whitespace-nowrap">
              <ViewTab on={view() === 'settings'} onClick={() => setView('settings')}>
                Settings
              </ViewTab>
              <ViewTab mono on={view() === 'file'} onClick={() => setView('file')}>
                {`${now().name || '…'}.toml`}
              </ViewTab>
              <Show when={buildHere()}>
                <ViewTab mono on={view() === 'build'} onClick={() => setView('build')}>
                  {now().dockerfile}
                </ViewTab>
              </Show>
            </div>
            <div class="min-h-0 flex-1 overflow-auto">
              <Switch>
                <Match when={view() === 'settings'}>
                  <SettingsForm
                    sandbox={now()}
                    set={set}
                    images={images()}
                    saved={!isNew()}
                    here={host()}
                    build={build()}
                    onBuild={() => props.onBuild(unwrap(now()), host())}
                    onShowBuild={() => props.onShowBuild(buildKey(props.id, host()))}
                  />
                </Match>
                <Match when={view() === 'file'}>
                  <RawFile id={props.id} />
                </Match>
                <Match when={view() === 'build'}>
                  <BuildFile sandbox={now()} set={set} />
                </Match>
              </Switch>
            </div>
            <AskAgent
              sandbox={now()}
              saved={!isNew() && now().scope === 'global'}
              host={host()}
              can={props.canAgent(host())}
              focus={!!props.askFirst}
              onAsk={(about, text) => {
                if (!about) askedToMake = true
                props.onAsk(host(), about, text)
              }}
            />
            <Show when={menu()}>
              {(at) => (
                <ContextMenu
                  x={at().x}
                  y={at().y}
                  items={[
                    { label: 'Duplicate', act: 'duplicate' },
                    'line' as const,
                    { label: isNew() ? 'Discard' : 'Remove…', act: 'remove', danger: true },
                  ]}
                  onAct={(act: string) => {
                    setMenu(undefined)
                    if (act === 'duplicate') {
                      props.onOpen(newSandboxOf(duplicate(now())))
                    } else if (isNew()) {
                      revertSandbox(props.id)
                      props.onGone(props.id)
                    } else {
                      const name = now().name
                      const id = props.id
                      void confirm(`Remove the sandbox ${name}? Its file is kept aside as .removed.`, 'Remove').then(async (yes) => {
                        if (!yes) return
                        const error = await removeSandbox(id, props.onSaved)
                        if (!error) props.onGone(id)
                      })
                    }
                  }}
                  onClose={() => setMenu(undefined)}
                />
              )}
            </Show>
          </div>
        )
      }}
    </Show>
  )
}

function ViewTab(props: { on: boolean; mono?: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={props.on}
      class={`-mb-px border-b-2 px-2.5 py-2 text-small ${props.on ? 'border-accent text-bright' : 'border-transparent text-muted hover:text-text'} ${props.mono ? 'font-mono' : ''}`}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
}

function Chip(props: { children: JSX.Element; tone?: string; title?: string; onClick?: () => void }) {
  const look = () => `inline-flex shrink-0 items-center gap-1 rounded-ui border border-line px-1.5 font-mono text-meta leading-5 ${props.tone ?? 'text-muted'}`
  return (
    <Show when={props.onClick} fallback={<span class={look()} title={props.title}>{props.children}</span>}>
      <button type="button" class={`${look()} hover:border-edge hover:bg-hover`} title={props.title} onClick={() => props.onClick!()}>
        {props.children}
      </button>
    </Show>
  )
}

/** Seconds since `from`, ticking. */
function useSeconds(from: () => number | undefined): () => number {
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  return () => Math.max(0, Math.round((now() - (from() ?? now())) / 1000))
}

/** The image, in the line: building (a click: its terminal), failed (likewise), built, or not built. */
function ImageState(props: {
  sandbox: SandboxEntry
  images: { host: string; built: boolean | null }[]
  build?: { started: number; code: number | null }
  onShow: () => void
}) {
  const seconds = useSeconds(() => props.build?.started)
  return (
    <Switch>
      <Match when={props.build && props.build.code === null}>
        <Chip tone="text-doing" title="Show the build's terminal" onClick={props.onShow}>
          <LoaderCircle size={11} class="animate-spin" />
          building… {seconds()}s
        </Chip>
      </Match>
      <Match when={props.build && props.build.code !== 0}>
        <Chip tone="text-failed" title="Show the build's terminal" onClick={props.onShow}>
          <TriangleAlert size={11} />
          build failed
        </Chip>
      </Match>
      <Match when={props.images.some((image) => image.built === false)}>
        <Chip tone="text-attention">not built</Chip>
      </Match>
      <Match when={props.images.some((image) => image.built)}>
        <Chip tone="text-done">built</Chip>
      </Match>
    </Switch>
  )
}

/** A part of the form: its title over its fields. */
function Section(props: { title: string; note?: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2.5">
      <div class="flex flex-col gap-0.5">
        <h4 class="text-label font-medium text-bright">{props.title}</h4>
        <Show when={props.note}>
          <span class="text-small text-muted">{props.note}</span>
        </Show>
      </div>
      {props.children}
    </section>
  )
}

/** The form, by part: the sandbox, its network, its image, how it runs (the command, your flags in it), what the model is told. */
function SettingsForm(props: {
  sandbox: SandboxEntry
  set: (change: Partial<SandboxEntry>) => void
  images: { host: string; built: boolean | null }[]
  saved: boolean
  /** The machine of the project on screen: where a build runs. */
  here: string
  build?: { started: number; code: number | null }
  onBuild: () => void
  onShowBuild: () => void
}) {
  const container = () => isContainer(props.sandbox.type)
  const picture = () => sandboxPicture(props.sandbox)
  /** Which backends this machine has (asked): one it lacks is offered, marked. */
  const has = (type: SandboxType) => machineOf('local')?.backends[type] ?? true
  return (
    <div class="mx-auto flex max-w-[760px] flex-col gap-7 px-6 py-5">
      <Section title="Sandbox">
        <div class="grid grid-cols-2 gap-3">
          <Field label="Name" note="Sessions pick it by this name.">
            <Text label="Sandbox name" mono value={props.sandbox.name} onInput={(name) => props.set({ name })} />
          </Field>
          <Field label="Type" note={has(props.sandbox.type) ? TYPE_NOTES[props.sandbox.type] : `${props.sandbox.type} is not installed on this machine.`}>
            <select
              aria-label="Sandbox type"
              class="field h-8 w-full"
              value={props.sandbox.type}
              onChange={(event) => props.set(withType(unwrap(props.sandbox), event.currentTarget.value as SandboxType))}
            >
              <For each={SANDBOX_TYPES}>
                {(type) => (
                  <option value={type}>
                    {type}
                    {has(type) ? '' : ' (not installed here)'}
                  </option>
                )}
              </For>
            </select>
          </Field>
          <Field label="Description" note="Shown in the sandbox picker." wide>
            <Text label="Description" value={props.sandbox.description} onInput={(description) => props.set({ description })} />
          </Field>
        </div>
      </Section>

      <Section title="Network">
        <div class="flex items-center gap-3">
          <span class={`min-w-0 flex-1 text-label ${picture().network.on ? 'text-doing' : 'text-text'}`}>{picture().network.how}</span>
          <Toggle on={props.sandbox.network} label="Network" onChange={(network) => props.set({ network })} />
        </div>
      </Section>

      <Show when={container()}>
        <Section title="Image">
          <div class="grid grid-cols-2 gap-3">
            <Field label="Image" note="What runs, and what the build makes.">
              <Text label="Image" mono value={props.sandbox.image} onInput={(image) => props.set({ image })} />
            </Field>
            <Field label="Build file" note="Next to the sandbox file. Empty: pulled, never built.">
              <Text
                label="Build file"
                mono
                value={props.sandbox.dockerfile}
                onInput={(dockerfile) => props.set({ dockerfile })}
              />
            </Field>
          </div>
          <Show when={props.sandbox.dockerfile}>
            <div class="overflow-hidden rounded-ui border border-line">
              <Show
                when={props.images.length}
                fallback={<p class="px-3 py-2 text-small text-muted">{props.saved ? 'No machine answered yet.' : 'Save it first: then each machine says whether its image is built.'}</p>}
              >
                <For each={props.images}>
                  {(one) => (
                    <div class="flex h-10 items-center gap-3 border-line px-3 not-first:border-t">
                      <span class="w-32 shrink-0 truncate text-small text-bright">{machineName(one.host)}</span>
                      <span class="min-w-0 flex-1 truncate font-mono text-small text-text">{props.sandbox.image}</span>
                      <Show
                        when={one.host === props.here && props.build}
                        fallback={
                          <Show
                            when={one.built}
                            fallback={
                              <span class="flex shrink-0 items-center gap-1 text-small text-attention">
                                <TriangleAlert size={12} />
                                not built
                              </span>
                            }
                          >
                            <span class="flex shrink-0 items-center gap-1 text-small text-done">
                              <Check size={12} />
                              built
                            </span>
                          </Show>
                        }
                      >
                        <BuildState build={props.build!} onShow={props.onShowBuild} />
                      </Show>
                      <Show when={one.host === props.here && !(props.build && props.build.code === null)}>
                        <button
                          type="button"
                          class="button h-7"
                          disabled={!props.saved || !buildLine(props.sandbox, one.host)}
                          title={props.saved ? `Builds it on ${machineName(one.host)}; its output a click away` : 'Save it first'}
                          onClick={() => props.onBuild()}
                        >
                          <Hammer size={13} />
                          {one.built ? 'Rebuild' : 'Build'}
                        </button>
                      </Show>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          </Show>
        </Section>
      </Show>

      <AccessForm sandbox={props.sandbox} set={props.set} />

      <Section title="Told to the model" note="While this sandbox is on: what is installed, what is not reachable.">
        <textarea
          aria-label="Told to the model"
          rows={4}
          class="field w-full resize-y py-1.5 text-label leading-relaxed"
          value={props.sandbox.instructions}
          onInput={(event) => props.set({ instructions: event.currentTarget.value })}
        />
      </Section>
    </div>
  )
}

/** A build in its row: running (its time) or failed; a click shows its terminal. */
function BuildState(props: { build: { started: number; code: number | null }; onShow: () => void }) {
  const seconds = useSeconds(() => props.build.started)
  return (
    <button
      type="button"
      class={`flex shrink-0 items-center gap-1 rounded-ui px-1.5 py-0.5 text-small hover:bg-hover ${props.build.code === null ? 'text-doing' : props.build.code === 0 ? 'text-done' : 'text-failed'}`}
      title="Show the build's terminal"
      onClick={() => props.onShow()}
    >
      <Switch>
        <Match when={props.build.code === null}>
          <LoaderCircle size={12} class="animate-spin" />
          building… {seconds()}s
        </Match>
        <Match when={props.build.code === 0}>
          <Check size={12} />
          built just now
        </Match>
        <Match when={true}>
          <TriangleAlert size={12} />
          build failed
        </Match>
      </Switch>
    </button>
  )
}

/**
 * What the tools see and how they are kept in (moka's `base_args`, in
 * place of its own flags): the folders, the environment, the other flags,
 * each edited as itself; the command they make, under them. Typed into,
 * the sandbox gets its own `base_args`; back to moka's own, none.
 */
function AccessForm(props: { sandbox: SandboxEntry; set: (change: Partial<SandboxEntry>) => void }) {
  const type = () => props.sandbox.type
  const args = () => props.sandbox.base_args ?? defaultBaseArgs(type())
  /** The parts as edited: a row being typed (no path yet) stays, though it writes nothing yet. */
  const [parts, setParts] = createStore<Access>(readAccess(untrack(type), untrack(args)))
  /** The arguments last written from here: coming back, the parts are not read again. */
  let wrote = ''
  createEffect(() => {
    const now = JSON.stringify([type(), args()])
    if (now !== wrote) setParts(reconcile(readAccess(type(), args())))
  })
  const write = (change: (now: Access) => void) => {
    setParts(produce(change))
    const out = accessArgs(type(), unwrap(parts))
    const same = JSON.stringify(out) === JSON.stringify(defaultBaseArgs(type()))
    wrote = JSON.stringify([type(), out])
    props.set({ base_args: same ? undefined : out })
  }
  const container = () => isContainer(type())
  const command = () => shellLine(sandboxCommand(props.sandbox))
  return (
    <Section title="Access" note="What the tools see, and how they are kept in. moka adds the project at /workspace and its worker.">
      <div class="flex items-center gap-2">
        <span class="text-small text-muted">{props.sandbox.base_args ? 'Your own.' : "moka's own."}</span>
        <Show when={props.sandbox.base_args}>
          <button type="button" class="button h-7" onClick={() => props.set({ base_args: undefined })}>
            Back to moka's
          </button>
        </Show>
      </div>

      <div class="flex flex-col gap-1.5">
        <span class="text-small text-bright">Folders</span>
        <div class="overflow-hidden rounded-ui border border-line">
          <div class="flex h-7 items-center gap-2 border-b border-line bg-panel px-2 text-meta text-muted">
            <span class="w-44 shrink-0">Inside</span>
            <span class="min-w-0 flex-1">From this machine</span>
            <span class="w-32 shrink-0">Access</span>
            <span class="w-7 shrink-0" />
          </div>
          <FixedRow inside="/workspace" from="the session's project" access="read-write" />
          <FixedRow inside="/opt/moka_worker.py" from="moka's worker" access="read-only" />
          <Index each={parts.paths}>
            {(path, at) => (
              <div class="flex h-9 items-center gap-2 border-t border-line px-2">
                <input
                  aria-label="Inside"
                  spellcheck={false}
                  class="field h-7 w-44 shrink-0 font-mono text-small"
                  value={path().inside}
                  onInput={(event) => {
                    const value = event.currentTarget.value
                    write((now) => {
                      // Inside follows the host path while they are the same.
                      now.paths[at]!.inside = value
                    })
                  }}
                />
                <input
                  aria-label="From this machine"
                  spellcheck={false}
                  class="field h-7 min-w-0 flex-1 font-mono text-small disabled:opacity-40"
                  disabled={path().mode === 'scratch'}
                  value={path().mode === 'scratch' ? 'memory, emptied each start' : path().from}
                  onInput={(event) => {
                    const value = event.currentTarget.value
                    write((now) => {
                      const row = now.paths[at]!
                      if (row.inside === row.from) row.inside = value
                      row.from = value
                    })
                  }}
                />
                <select
                  aria-label="Access"
                  class={`field h-7 w-32 shrink-0 text-small ${path().mode === 'read-write' ? 'text-doing' : path().mode === 'read-only' ? 'text-done' : ''}`}
                  value={path().mode}
                  onChange={(event) => {
                    const mode = event.currentTarget.value as AccessPath['mode']
                    write((now) => {
                      now.paths[at]!.mode = mode
                    })
                  }}
                >
                  <option value="read-only">read-only</option>
                  <option value="read-write">read-write</option>
                  <option value="scratch">scratch</option>
                </select>
                <RemoveButton label={`Remove ${path().inside || 'this folder'}`} onClick={() => write((now) => void now.paths.splice(at, 1))} />
              </div>
            )}
          </Index>
        </div>
        <button type="button" class="button h-7 self-start" onClick={() => write((now) => void now.paths.push({ from: '', inside: '', mode: 'read-only' }))}>
          <Plus size={13} />
          Add a folder
        </button>
      </div>

      <div class="flex flex-col gap-1.5">
        <div class="flex items-center gap-3">
          <span class="flex-1 text-small text-bright">Environment</span>
          <Show when={!container()}>
            <span class="text-small text-muted">This machine's variables cleared first</span>
            <Toggle on={parts.clearEnv} label="This machine's variables cleared first" onChange={(on) => write((now) => void (now.clearEnv = on))} />
          </Show>
        </div>
        <Show when={parts.env.length}>
          <div class="overflow-hidden rounded-ui border border-line">
            <Index each={parts.env}>
              {(variable, at) => (
                <div class="flex h-9 items-center gap-2 border-line px-2 not-first:border-t">
                  <input
                    aria-label="Variable"
                    spellcheck={false}
                    class="field h-7 w-44 shrink-0 font-mono text-small"
                    value={variable().name}
                    onInput={(event) => {
                      const value = event.currentTarget.value
                      write((now) => void (now.env[at]!.name = value))
                    }}
                  />
                  <span class="text-muted">=</span>
                  <input
                    aria-label="Value"
                    spellcheck={false}
                    class="field h-7 min-w-0 flex-1 font-mono text-small"
                    value={variable().value}
                    onInput={(event) => {
                      const value = event.currentTarget.value
                      write((now) => void (now.env[at]!.value = value))
                    }}
                  />
                  <RemoveButton label={`Remove ${variable().name || 'this variable'}`} onClick={() => write((now) => void now.env.splice(at, 1))} />
                </div>
              )}
            </Index>
          </div>
        </Show>
        <div class="flex items-center gap-3">
          <button type="button" class="button h-7" onClick={() => write((now) => void now.env.push({ name: '', value: '' }))}>
            <Plus size={13} />
            Add a variable
          </button>
          <span class="text-meta text-muted">$NAME as a value: this machine's own.</span>
        </div>
      </div>

      <label class="flex flex-col gap-1.5">
        <span class="text-small text-bright">Other flags, one argument per line</span>
        <textarea
          aria-label="Other flags"
          spellcheck={false}
          rows={Math.max(2, parts.other.length + 1)}
          class="field w-full resize-y py-1.5 font-mono text-small"
          value={parts.other.join('\n')}
          onInput={(event) => {
            const lines = event.currentTarget.value.split('\n')
            write((now) => void (now.other = lines))
          }}
        />
      </label>
      <Show when={props.sandbox.run_args.length}>
        <label class="flex flex-col gap-1.5">
          <span class="text-small text-bright">Added last, after moka's (run_args)</span>
          <textarea
            aria-label="Added last"
            spellcheck={false}
            rows={props.sandbox.run_args.length + 1}
            class="field w-full resize-y py-1.5 font-mono text-small"
            value={props.sandbox.run_args.join('\n')}
            onInput={(event) => props.set({ run_args: event.currentTarget.value.split('\n') })}
          />
        </label>
      </Show>
      <details class="group">
        <summary class="cursor-pointer text-small text-muted hover:text-text">The command moka runs</summary>
        <pre class="mt-2 rounded-ui border border-line bg-panel p-3 font-mono text-small break-all whitespace-pre-wrap text-text">{command()}</pre>
      </details>
    </Section>
  )
}

function FixedRow(props: { inside: string; from: string; access: string }) {
  return (
    <div class="flex h-9 items-center gap-2 px-2 text-small text-muted" title="moka's: always there">
      <span class="w-44 shrink-0 truncate pl-2 font-mono">{props.inside}</span>
      <span class="min-w-0 flex-1 truncate pl-2">{props.from}</span>
      <span class="w-32 shrink-0 pl-2 font-mono text-meta">{props.access}</span>
      <span class="w-7 shrink-0" />
    </div>
  )
}

function RemoveButton(props: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class="flex size-7 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-failed"
      aria-label={props.label}
      title={props.label}
      onClick={() => props.onClick()}
    >
      <X size={13} />
    </button>
  )
}

/**
 * The sandbox's file as text: the same unsaved changes as the form. What
 * is typed becomes them once it reads as a sandbox; until then it says
 * why, and Save waits.
 */
function RawFile(props: { id: string }) {
  const sandbox = () => sandboxDraft(props.id)!
  const [typed, setTyped] = createSignal<string>()
  const [problem, setProblem] = createSignal<string>()
  const same = (one: SandboxEntry, other: SandboxEntry) => JSON.stringify(sandboxData(one)) === JSON.stringify(sandboxData(other))
  /** The file as on disk while the sandbox is what it holds: its comments shown. */
  const onDisk = () => {
    const file = loaded()?.sandboxFiles[entryFile('sandboxes', sandbox())]
    if (!file) return undefined
    try {
      return same(sandboxFromText(file.text, sandbox()), sandbox()) ? file.text : undefined
    } catch {
      return undefined
    }
  }
  const text = () => {
    const now = typed()
    if (now !== undefined) {
      if (problem()) return now
      try {
        if (same(sandboxFromText(now, sandbox()), sandbox())) return now
      } catch {
        return now
      }
    }
    return onDisk() ?? sandboxKeysText(sandbox())
  }
  onCleanup(() => holdSandbox(props.id, undefined))
  return (
    <div class="flex h-full min-h-0 flex-col">
      <Show when={problem()}>
        <p role="alert" class="shrink-0 border-b border-line px-6 py-1.5 text-small text-failed">
          Not read: {problem()}. Save waits until it reads.
        </p>
      </Show>
      <div class="min-h-0 flex-1">
        <TextEditor
          label={`${sandbox().name}.toml`}
          filename={`${sandbox().name}.toml`}
          value={text()}
          onChange={(now) => {
            setTyped(now)
            try {
              const read = sandboxFromText(now, unwrap(sandbox()))
              setProblem(undefined)
              editSandbox(props.id, read, true)
              holdSandbox(props.id, undefined)
            } catch (error) {
              setProblem(errorText(error))
              // Typed: the sandbox now has changes (none in its keys yet), held.
              editSandbox(props.id, {})
              holdSandbox(props.id, `${sandbox().name}.toml does not read: ${errorText(error)}`)
            }
          }}
        />
      </div>
    </div>
  )
}

/** The build file next to the sandbox file, as text: Save writes it, never builds. */
function BuildFile(props: { sandbox: SandboxEntry; set: (change: Partial<SandboxEntry>) => void }) {
  return (
    <Show
      when={props.sandbox.build !== undefined}
      fallback={
        <div class="flex items-center gap-3 px-6 py-5">
          <span class="text-label text-muted">No {props.sandbox.dockerfile} next to it yet.</span>
          <button type="button" class="button h-7" onClick={() => props.set({ build: buildStarter(props.sandbox.name) })}>
            Start one
          </button>
        </div>
      }
    >
      <div class="flex h-full min-h-0 flex-col">
        <p class="shrink-0 border-b border-line px-6 py-1.5 text-meta text-muted">The image needs python3: moka runs its worker with it.</p>
        <div class="min-h-0 flex-1">
          <TextEditor
            label={props.sandbox.dockerfile}
            filename={/ockerfile|ontainerfile/.test(props.sandbox.dockerfile) ? 'Dockerfile' : props.sandbox.dockerfile}
            value={props.sandbox.build ?? ''}
            onChange={(build) => props.set({ build })}
          />
        </div>
      </div>
    </Show>
  )
}

/**
 * The agent, asked about this sandbox: a setup session opens as a tab,
 * the request sent; it writes the files and builds, asking before each
 * command. A sandbox not saved yet: the agent makes it, under its name.
 */
function AskAgent(props: {
  sandbox: SandboxEntry
  saved: boolean
  host: string
  can: boolean
  focus: boolean
  onAsk: (about: string | undefined, text: string) => void
}) {
  const [text, setText] = createSignal('')
  let field: HTMLInputElement | undefined
  onMount(() => props.focus && queueMicrotask(() => field?.focus()))
  const send = () => {
    const request = text().trim()
    if (!request) return
    const about = props.saved ? props.sandbox.name : undefined
    props.onAsk(about, about ? `Change the sandbox ${about}: ${request}` : `Make a sandbox named ${props.sandbox.name}: ${request}`)
    setText('')
  }
  return (
    <div class="shrink-0 border-t border-line px-5 py-2.5">
      <Show when={props.can} fallback={<p class="text-small text-muted">The agent needs a session in a project of {machineName(props.host)} to start from.</p>}>
        <form
          class="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            send()
          }}
        >
          <Sparkles size={14} class="shrink-0 text-accent" />
          <input
            ref={field}
            type="text"
            aria-label="Ask the agent"
            class="field h-8 min-w-0 flex-1"
            placeholder={props.saved ? `Ask the agent: add ffmpeg to ${props.sandbox.name}, then rebuild` : 'Describe it to the agent: Python 3.12 and uv, network on'}
            value={text()}
            onInput={(event) => setText(event.currentTarget.value)}
          />
          <button type="submit" class="button-primary h-8" disabled={!text().trim()}>
            Ask
          </button>
        </form>
      </Show>
    </div>
  )
}
