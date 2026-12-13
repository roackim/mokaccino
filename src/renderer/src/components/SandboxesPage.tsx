/**
 * Settings › Sandboxes: every sandbox of moka's config, shown whole (what
 * the tools inside see, the command moka runs, the image on each machine,
 * the sessions using it, the file itself), edited as the other moka parts
 * are (a draft, Save, then moka checks), or handed to the agent.
 */
import { Check, Ellipsis, Globe, Monitor, Plus, RefreshCw, Server, Shield, Sparkles, TriangleAlert, Wrench } from 'lucide-solid'
import { createEffect, createSignal, For, Index, Match, on, onCleanup, onMount, Show, Switch, untrack, type JSX } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import {
  SANDBOX_TYPES,
  sandboxData,
  sandboxFromText,
  sandboxKeysText,
  type HostState,
  type SandboxEntry,
  type SandboxMachine,
  type SandboxType,
  type SessionInfo,
} from '../../../shared'
import {
  BUILD_FILE_NAMES,
  buildCommand,
  buildStarter,
  isContainer,
  sandboxCommand,
  sandboxPicture,
  shellLine,
  type SeenPath,
} from '../../../core/sandbox-view'
import { CodeBlock } from './CodeBlock'
import { errorText } from '../notices'
import { api } from '../api'
import { CopyButton } from './ui/CopyButton'
import { clone, type ConfigFocus, drafts, entryFile, freeName, holdSave, loaded, mokaProblems, saved, setDrafts } from '../moka-config'
import { ContextMenu } from './ContextMenu'
import { TextEditor } from './TextEditor'
import { MokaPage } from './MokaPage'
import { Field, Lines, Problem, Text, Toggle } from './ui/settings'

const TYPE_LABELS: Record<SandboxType, string> = { bubblewrap: 'bubblewrap', podman: 'podman', docker: 'docker' }
const TYPE_NOTES: Record<SandboxType, string> = {
  bubblewrap: "This machine's own programs, read-only; no image to build. Linux only.",
  podman: 'A container from an image you build (rootless by default).',
  docker: 'A container from an image you build.',
}

/** What each machine said, or is saying. */
type Asked = SandboxMachine | { loading: true }
const [machines, setMachines] = createStore<Record<string, Asked>>({})

function ask(host: string): void {
  setMachines(host, { loading: true })
  api
    .sandboxMachine(host)
    .then((machine) => setMachines(host, reconcile(machine)))
    .catch((failure: Error) =>
      setMachines(host, {
        backends: { bubblewrap: false, podman: false, docker: false },
        images: {},
        error: errorText(failure),
      }),
    )
}

const machineName = (host: string) => (host === 'local' ? 'This machine' : host)

export function MokaSandboxesPage(props: {
  onSaved: () => void
  /** Every session: which use which sandbox. */
  sessions: SessionInfo[]
  /** The remote hosts of the projects. */
  hosts: Record<string, HostState>
  /** Whether a sandbox setup session can start on `host` (a session of a project there to start it from). */
  canAgent: (host: string) => boolean
  /** Opens a setup session on `host`: to change `sandbox` (else a new one), its input holding `text`. */
  onAgent: (host: string, sandbox?: string, text?: string) => void
  /** Opens a setup session on `host` and sends it `text` at once (the editor's "Ask the agent"). */
  onAsk: (host: string, sandbox: string | undefined, text: string) => void
  /** Opened on a sandbox (from the right panel): that one picked. */
  focus?: ConfigFocus
}) {
  const sandboxes = () => drafts.sandboxes ?? []
  const [picked, setPicked] = createSignal(0)
  createEffect(on([() => props.focus, () => sandboxes().length], ([focus]) => {
    const index = focus ? sandboxes().findIndex((one) => one.name === focus.name && one.project === focus.project) : -1
    if (index >= 0) setPicked(index)
  }))
  // The one picked gone (removed): the nearest.
  createEffect(() => {
    if (picked() >= sandboxes().length && sandboxes().length) setPicked(sandboxes().length - 1)
  })
  const hosts = () => ['local', ...Object.keys(props.hosts).sort()]
  onMount(() => {
    if (!machines['local'] || 'error' in machines['local']) ask('local')
  })
  // Each remote host once it is reached (not before: asking reaches it, which the user may not want yet).
  createEffect(() => {
    for (const [host, state] of Object.entries(props.hosts)) {
      if (state.state === 'ready' && !untrack(() => machines[host])) ask(host)
    }
  })
  /** The backend a new sandbox starts with: the first installed here, bubblewrap first. */
  const firstBackend = (): SandboxType => {
    const here = machines['local']
    return (here && 'backends' in here && SANDBOX_TYPES.find((type) => here.backends[type])) || 'bubblewrap'
  }
  const add = () => {
    const name = freeName('box', sandboxes().map((one) => one.name))
    setDrafts('sandboxes', sandboxes().length, withType(blank(name), firstBackend()))
    setPicked(sandboxes().length - 1)
  }
  const general = () => {
    const known = new Set(sandboxes().map((one) => entryFile('sandboxes', one)))
    return mokaProblems('sandboxes').filter((problem) => !known.has(problem.file!))
  }
  const agentHosts = () => hosts().filter((host) => props.canAgent(host))
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  return (
    <MokaPage
      part="sandboxes"
      title="Sandboxes"
      note="Where a session's tools run, apart from the rest of the machine. Pick one per session under the message box."
      file="sandboxes/"
      onSaved={() => {
        props.onSaved()
        // What was saved may have new images to look for.
        for (const host of hosts()) if (machines[host]) ask(host)
      }}
    >
      {/* Narrow (a tab beside a chat): the list gives way to a picker above the editor. */}
      <div class="@container">
      <div class="flex h-[640px] overflow-hidden rounded-box border border-line">
        <div class="hidden w-56 shrink-0 flex-col border-r border-line @2xl:flex">
          <div role="listbox" aria-label="Sandboxes" class="min-h-0 flex-1 overflow-auto py-1">
            <Show when={sandboxes().length} fallback={<p class="px-3 py-2 text-small text-muted">None yet: tools run on the machine itself.</p>}>
              <Index each={sandboxes()}>
                {(sandbox, index) => (
                  <SandboxRow sandbox={sandbox()} hosts={hosts()} picked={picked() === index} onPick={() => setPicked(index)} />
                )}
              </Index>
            </Show>
          </div>
          <div class="border-t border-line p-2">
            <button
              type="button"
              class="button w-full justify-center"
              aria-haspopup="menu"
              onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect()
                setMenu({ x: box.left, y: box.top - 4 - 36 * (1 + agentHosts().length) })
              }}
            >
              <Plus size={13} />
              New sandbox
            </button>
          </div>
        </div>
        <div class="flex min-w-0 flex-1 flex-col">
          <div class="flex shrink-0 items-center gap-2 border-b border-line px-3 py-2 @2xl:hidden">
            <select
              aria-label="Sandbox"
              class="field h-8 min-w-0 flex-1 font-mono"
              value={picked()}
              onChange={(event) => setPicked(Number(event.currentTarget.value))}
            >
              <Index each={sandboxes()}>{(sandbox, index) => <option value={index}>{sandbox().name || '…'}</option>}</Index>
            </select>
            <button type="button" class="button h-8" aria-label="New sandbox" onClick={add}>
              <Plus size={13} />
            </button>
          </div>
          {/* One editor a sandbox: another picked, made anew (its view back to Settings). */}
          <Show
            when={sandboxes()[picked()] ? picked() + 1 : 0}
            keyed
            fallback={<p class="p-6 text-label text-muted">Add one: a sandbox keeps the agent's tools apart from the rest of the machine.</p>}
          >
            {(at) => (
              <SandboxEditor
                index={at - 1}
                hosts={hosts()}
                sessions={props.sessions}
                agentHosts={agentHosts()}
                onAgent={props.onAgent}
                onAsk={props.onAsk}
                onDuplicate={() => duplicateAt(at - 1, setPicked)}
                onRemove={() => removeAt(at - 1)}
              />
            )}
          </Show>
        </div>
      </div>
      </div>
      <For each={general()}>
        {(problem) => <Problem text={problem.file ? `${problem.file}: ${problem.message}` : problem.message} />}
      </For>
      <Machines hosts={hosts()} />
      <Show when={menu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'Empty', act: 'blank' },
              ...agentHosts().map((host) => ({
                label: `With the agent${agentHosts().length > 1 ? ` on ${machineName(host)}` : ''}…`,
                act: `agent:${host}`,
              })),
            ]}
            onAct={(act: string) => {
              setMenu(undefined)
              if (act === 'blank') add()
              else props.onAgent(act.slice('agent:'.length))
            }}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </MokaPage>
  )
}

/** The sandbox at `index` copied under a free name, the copy picked. */
function duplicateAt(index: number, pick: (index: number) => void): void {
  const all = drafts.sandboxes ?? []
  const copy = duplicate(all[index]!, all.map((one) => one.name))
  setDrafts('sandboxes', all.length, copy)
  pick(all.length)
}

function removeAt(index: number): void {
  setDrafts('sandboxes', (drafts.sandboxes ?? []).filter((_, at) => at !== index))
}

/** Its images on the machines that answered: built (true), not (false), pulled as it is (null). */
function imagesOf(sandbox: SandboxEntry, hosts: string[]): { host: string; built: boolean | null }[] {
  return hosts.flatMap((host) => {
    const machine = machines[host]
    if (!machine || 'loading' in machine || machine.error || !(sandbox.name in machine.images)) return []
    return [{ host, built: machine.images[sandbox.name] ?? null }]
  })
}

/** A sandbox in the list: its shield, name and type; a sign when its image is missing somewhere, or moka finds a problem. */
function SandboxRow(props: { sandbox: SandboxEntry; hosts: string[]; picked: boolean; onPick: () => void }) {
  const unbuilt = () => isContainer(props.sandbox.type) && imagesOf(props.sandbox, props.hosts).some((image) => image.built === false)
  const problems = () => mokaProblems('sandboxes').some((problem) => problem.file === entryFile('sandboxes', props.sandbox))
  return (
    <button
      type="button"
      role="option"
      aria-selected={props.picked}
      class={`flex h-8 w-full items-center gap-2 px-3 text-left ${props.picked ? 'bg-raised text-bright' : 'text-text hover:bg-hover'}`}
      onClick={() => props.onPick()}
    >
      <Shield size={13} class="shrink-0 text-done" />
      <span class="min-w-0 truncate font-mono text-label">{props.sandbox.name || '…'}</span>
      <span class="min-w-0 flex-1 truncate text-meta text-muted">{props.sandbox.type}</span>
      <Show when={props.sandbox.network}>
        <Globe size={11} class="shrink-0 text-muted" aria-label="Network on" />
      </Show>
      <Show when={unbuilt()}>
        <TriangleAlert size={12} class="shrink-0 text-attention" aria-label="Not built" />
      </Show>
      <Show when={problems()}>
        <span class="size-1.5 shrink-0 rounded-full bg-failed" aria-label="moka finds a problem" />
      </Show>
    </button>
  )
}

/** The machines sandboxes run on: their backends, asked again on demand. */
function Machines(props: { hosts: string[] }) {
  return (
    <section class="flex flex-col gap-1.5">
      <div class="flex items-baseline gap-2">
        <h3 class="text-label font-medium text-bright">Machines</h3>
        <span class="text-small text-muted">A sandbox runs where its session runs; an image is built on each machine that uses it.</span>
      </div>
      <div class="overflow-hidden rounded-box border border-line">
        <For each={props.hosts}>
          {(host) => {
            const said = () => machines[host]
            const machine = () => {
              const value = said()
              return value && !('loading' in value) ? value : undefined
            }
            return (
              <div class="flex h-10 items-center gap-3 border-line px-4 not-first:border-t">
                {host === 'local' ? <Monitor size={14} class="shrink-0 text-muted" /> : <Server size={14} class="shrink-0 text-muted" />}
                <span class={`w-36 shrink-0 truncate text-label text-bright ${host === 'local' ? '' : 'font-mono'}`}>{machineName(host)}</span>
                <Show
                  when={machine() && !machine()!.error}
                  fallback={
                    <span class={`min-w-0 flex-1 truncate text-small ${machine()?.error ? 'text-failed' : 'text-muted'}`} title={machine()?.error}>
                      {said() === undefined ? 'Not reached yet' : machine()?.error ?? 'Asking…'}
                    </span>
                  }
                >
                  <span class="flex min-w-0 flex-1 items-center gap-1.5">
                    <For each={SANDBOX_TYPES}>
                      {(type) => (
                        <span
                          class={`inline-flex h-6 items-center gap-1 rounded-ui border px-2 font-mono text-meta ${
                            machine()!.backends[type] ? 'border-done/40 text-done' : 'border-line text-muted line-through'
                          }`}
                          title={machine()!.backends[type] ? `${type} is installed` : `${type} is not installed`}
                        >
                          {type}
                        </span>
                      )}
                    </For>
                  </span>
                </Show>
                <button
                  type="button"
                  class="flex size-7 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright disabled:opacity-40"
                  title={host === 'local' ? 'Ask again' : `Ask ${host} again (reaches it)`}
                  aria-label={`Ask ${machineName(host)} again`}
                  disabled={!!said() && 'loading' in said()!}
                  onClick={() => ask(host)}
                >
                  <RefreshCw size={13} />
                </button>
              </div>
            )
          }}
        </For>
      </div>
    </section>
  )
}

type View = 'settings' | 'file' | 'build' | 'command'

/**
 * One sandbox, edited: its line (what it is, its image, the sessions on
 * it, Build and more), then its views: Settings (the form), its file and
 * its build file (as text, the same draft), the command moka runs; under
 * them, the agent, asked in place.
 */
function SandboxEditor(props: {
  index: number
  hosts: string[]
  sessions: SessionInfo[]
  agentHosts: string[]
  onAgent: (host: string, sandbox?: string, text?: string) => void
  onAsk: (host: string, sandbox: string | undefined, text: string) => void
  onDuplicate: () => void
  onRemove: () => void
}) {
  const sandbox = () => drafts.sandboxes![props.index]!
  const [view, setView] = createSignal<View>('settings')
  const set = (change: Partial<SandboxEntry>) => setDrafts('sandboxes', props.index, change)
  const problems = () => mokaProblems('sandboxes').filter((problem) => problem.file === entryFile('sandboxes', sandbox()))
  /** Saved under this name and scope: moka knows it (its image, its file). */
  const savedAs = () => saved.sandboxes?.find((one) => one.name === sandbox().name && entryFile('sandboxes', one) === entryFile('sandboxes', sandbox()))
  const images = () => imagesOf(sandbox(), props.hosts)
  const unbuilt = () => (isContainer(sandbox().type) ? images().filter((image) => image.built === false).map((image) => image.host) : [])
  const users = () => props.sessions.filter((session) => session.settings.sandbox === sandbox().name)
  const container = () => isContainer(sandbox().type)
  /** Its build file is next to it: edited here as text. */
  const buildHere = () => container() && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(sandbox().dockerfile)
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  // The view of a build file gone (a bubblewrap now): Settings.
  createEffect(() => view() === 'build' && !buildHere() && setView('settings'))
  const views = (): { value: View; label: string }[] => [
    { value: 'settings', label: 'Settings' },
    { value: 'file', label: `${sandbox().name || '…'}.toml` },
    ...(buildHere() ? [{ value: 'build' as const, label: sandbox().dockerfile }] : []),
    { value: 'command', label: 'Command' },
  ]
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <div class="flex shrink-0 flex-col gap-1 border-b border-line px-5 pt-3.5 pb-3">
        <div class="flex min-w-0 items-center gap-2">
          <Shield size={15} class="shrink-0 text-done" />
          <span class="min-w-0 truncate font-mono text-ui text-bright">{sandbox().name || '…'}</span>
          <Chip>{TYPE_LABELS[sandbox().type]}</Chip>
          <Chip tone={sandbox().network ? 'text-doing' : undefined}>{sandbox().network ? 'network' : 'offline'}</Chip>
          <Show when={container()}>
            <Show
              when={unbuilt().length}
              fallback={
                <Show when={images().some((image) => image.built)}>
                  <Chip tone="text-done">built</Chip>
                </Show>
              }
            >
              <Chip tone="text-attention">not built</Chip>
            </Show>
          </Show>
          <Show when={sandbox().scope === 'local'}>
            <Chip title={loaded()?.sandboxFiles[entryFile('sandboxes', sandbox())]?.projectPath}>project</Chip>
          </Show>
          <span class="flex-1" />
          <Show when={savedAs() && sandbox().scope === 'global' && unbuilt().find((host) => props.agentHosts.includes(host))}>
            {(host) => (
              <button
                type="button"
                class="button-primary h-7"
                title="A setup session builds it, asking before the command"
                onClick={() => props.onAsk(host(), sandbox().name, `Build the image of the sandbox ${sandbox().name}.`)}
              >
                <Wrench size={13} />
                Build
              </button>
            )}
          </Show>
          <button
            type="button"
            class="flex size-7 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
            aria-label={`More for ${sandbox().name}`}
            aria-haspopup="menu"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              setMenu({ x: box.right - 180, y: box.bottom + 4 })
            }}
          >
            <Ellipsis size={15} />
          </button>
        </div>
        <div class="flex min-w-0 items-center gap-2 pl-6 text-small text-muted">
          <span class="min-w-0 truncate">{sandbox().description || TYPE_NOTES[sandbox().type]}</span>
          <span class="flex-1" />
          <span class="shrink-0" title={users().map((session) => session.title || 'New session').join('\n')}>
            {users().length ? `${users().length} ${users().length === 1 ? 'session' : 'sessions'} on it` : 'No session on it'}
            <Show when={users().some((session) => session.stale)}>
              <span class="text-attention"> · restart to apply</span>
            </Show>
          </span>
        </div>
        <For each={problems()}>{(problem) => <p class="pl-6 text-small text-failed">{problem.message}</p>}</For>
      </div>
      <div role="tablist" aria-label="View" class="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-4 whitespace-nowrap">
        <For each={views()}>
          {(one) => (
            <button
              type="button"
              role="tab"
              aria-selected={view() === one.value}
              class={`-mb-px border-b-2 px-2.5 py-2 text-small ${
                view() === one.value ? 'border-accent text-bright' : 'border-transparent text-muted hover:text-text'
              } ${one.value === 'settings' || one.value === 'command' ? '' : 'font-mono'}`}
              onClick={() => setView(one.value)}
            >
              {one.label}
            </button>
          )}
        </For>
      </div>
      <div class="min-h-0 flex-1 overflow-auto">
        <Switch>
          <Match when={view() === 'settings'}>
            <SettingsForm sandbox={sandbox()} set={set} images={images()} known={!!savedAs()} agentHosts={props.agentHosts} onAsk={props.onAsk} />
          </Match>
          <Match when={view() === 'file'}>
            <RawFile index={props.index} />
          </Match>
          <Match when={view() === 'build'}>
            <BuildFile sandbox={sandbox()} set={set} />
          </Match>
          <Match when={view() === 'command'}>
            <div class="flex flex-col gap-2 p-5">
              <CodeBlock lang="shellscript" text={shellLine(sandboxCommand(sandbox()))} class="[&_pre]:break-all [&_pre]:whitespace-pre-wrap" />
              <p class="text-meta text-muted">The command moka runs the tools with. &lt;project&gt;: the session's project folder; &lt;moka&gt;: moka's own files.</p>
            </div>
          </Match>
        </Switch>
      </div>
      <AskAgent sandbox={sandbox()} known={!!savedAs()} hosts={props.agentHosts} onAsk={props.onAsk} />
      <Show when={menu()}>
        {(at) => (
          <ContextMenu
            x={at().x}
            y={at().y}
            items={[
              { label: 'Duplicate', act: 'duplicate' },
              ...(savedAs() && sandbox().scope === 'global'
                ? props.agentHosts.map((host) => ({ label: `Change with the agent${props.agentHosts.length > 1 ? ` on ${machineName(host)}` : ''}…`, act: `agent:${host}` }))
                : []),
              'line' as const,
              { label: 'Remove', act: 'remove', danger: true },
            ]}
            onAct={(act: string) => {
              setMenu(undefined)
              if (act === 'duplicate') props.onDuplicate()
              else if (act === 'remove') props.onRemove()
              else props.onAgent(act.slice('agent:'.length), sandbox().name)
            }}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </div>
  )
}

function Chip(props: { children: string; tone?: string; title?: string }) {
  return (
    <span class={`shrink-0 rounded-ui border border-line px-1.5 font-mono text-meta leading-5 ${props.tone ?? 'text-muted'}`} title={props.title}>
      {props.children}
    </span>
  )
}

/** A part of the form: its title over its fields. */
function Section(props: { title: string; note?: string; children: JSX.Element }) {
  return (
    <section class="flex flex-col gap-2.5">
      <div class="flex items-baseline gap-2">
        <h4 class="text-label font-medium text-bright">{props.title}</h4>
        <Show when={props.note}>
          <span class="text-small text-muted">{props.note}</span>
        </Show>
      </div>
      {props.children}
    </section>
  )
}

/** The form, by part: what it is, its network, its image, what the tools see, what the model is told. */
function SettingsForm(props: {
  sandbox: SandboxEntry
  set: (change: Partial<SandboxEntry>) => void
  images: { host: string; built: boolean | null }[]
  known: boolean
  agentHosts: string[]
  onAsk: (host: string, sandbox: string | undefined, text: string) => void
}) {
  const container = () => isContainer(props.sandbox.type)
  const picture = () => sandboxPicture(props.sandbox)
  return (
    <div class="flex flex-col gap-6 p-5">
      <Section title="Sandbox">
        <div class="grid grid-cols-2 gap-3">
          <Field label="Name" note="Sessions pick it by this name: renaming leaves theirs behind.">
            <Text label="Sandbox name" mono value={props.sandbox.name} onInput={(name) => props.set({ name })} />
          </Field>
          <Field label="Type" note={TYPE_NOTES[props.sandbox.type]}>
            <select
              aria-label="Sandbox type"
              class="field h-8 w-full"
              value={props.sandbox.type}
              onChange={(event) => props.set(withType(unwrap(props.sandbox), event.currentTarget.value as SandboxType))}
            >
              <For each={SANDBOX_TYPES}>{(type) => <option value={type}>{TYPE_LABELS[type]}</option>}</For>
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
        <Section title="Image" note={props.sandbox.dockerfile ? 'built from its build file, on each machine that uses it' : 'pulled as it is'}>
          <div class="grid grid-cols-2 gap-3">
            <Field label="Image" note="What runs, and what the build makes.">
              <Text label="Image" mono placeholder="python:3.12-slim" value={props.sandbox.image} onInput={(image) => props.set({ image })} />
            </Field>
            <Field label="Build file" note="Next to the sandbox file. Empty: pulled, never built.">
              <Text
                label="Build file"
                mono
                placeholder={`${props.sandbox.name}.${BUILD_FILE_NAMES[props.sandbox.type as 'podman' | 'docker']}`}
                value={props.sandbox.dockerfile}
                onInput={(dockerfile) => props.set({ dockerfile })}
              />
            </Field>
          </div>
          <ImagePart sandbox={props.sandbox} images={props.images} known={props.known} agentHosts={props.agentHosts} onAsk={props.onAsk} />
        </Section>
      </Show>
      <Section title="What the tools see" note="Nothing else of the machine is there.">
        <div class="overflow-hidden rounded-ui border border-line">
          <For each={picture().files}>{(seen) => <SeenRow seen={seen} />}</For>
        </div>
        <Field
          label="Runtime flags"
          note={
            container()
              ? `One argument per line, added to ${props.sandbox.type} run: -v /host:/inside:ro, --env NAME=value, --memory 4g…`
              : 'One argument per line, added to bwrap: --ro-bind /host /inside, --setenv NAME value…'
          }
        >
          <Lines
            label="Runtime flags"
            rows={3}
            placeholder={container() ? '--userns=keep-id\n-v\n/data:/data:ro' : '--ro-bind\n/opt/tools\n/opt/tools'}
            value={props.sandbox.run_args}
            onChange={(run_args) => props.set({ run_args })}
          />
        </Field>
        <Show when={picture().environment.set.length || picture().environment.unset.length || picture().limits.length}>
          <div class="flex flex-wrap gap-x-6 gap-y-1 font-mono text-small text-text">
            <For each={picture().environment.set}>
              {(variable) => (
                <span>
                  {variable.name}
                  <span class="text-muted">{variable.value === undefined ? ' (from the host)' : `=${variable.value}`}</span>
                </span>
              )}
            </For>
            <For each={picture().environment.unset}>{(name) => <span class="text-muted line-through">{name}</span>}</For>
            <For each={picture().limits}>
              {(limit) => (
                <span>
                  <span class="text-muted">{limit.what} </span>
                  {limit.value}
                </span>
              )}
            </For>
          </div>
        </Show>
      </Section>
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

/**
 * The sandbox's file as text: the same draft as the form. What is typed
 * goes to the draft once it reads as a sandbox; until then it says why,
 * and Save waits.
 */
function RawFile(props: { index: number }) {
  const sandbox = () => drafts.sandboxes![props.index]!
  const where = () => `raw:${props.index}`
  /** What was typed, while it is the draft (or not readable yet). */
  const [typed, setTyped] = createSignal<string>()
  const [problem, setProblem] = createSignal<string>()
  /** The file as on disk, when the draft is what it holds (its comments then shown). */
  const onDisk = () => {
    const file = loaded()?.sandboxFiles[entryFile('sandboxes', sandbox())]
    if (!file) return undefined
    try {
      const read = sandboxFromText(file.text, sandbox())
      return JSON.stringify(sandboxData(read)) === JSON.stringify(sandboxData(sandbox())) ? file.text : undefined
    } catch {
      return undefined
    }
  }
  const text = () => {
    const now = typed()
    if (now !== undefined) {
      if (problem()) return now
      try {
        if (JSON.stringify(sandboxData(sandboxFromText(now, sandbox()))) === JSON.stringify(sandboxData(sandbox()))) return now
      } catch {
        return now
      }
    }
    return onDisk() ?? sandboxKeysText(sandbox())
  }
  onCleanup(() => holdSave('sandboxes', where(), undefined))
  return (
    <div class="flex h-full min-h-0 flex-col">
      <Show when={problem()}>
        <p role="alert" class="shrink-0 border-b border-line px-5 py-1.5 text-small text-failed">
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
              holdSave('sandboxes', where(), undefined)
              setDrafts('sandboxes', props.index, reconcile(read))
            } catch (error) {
              setProblem(errorText(error))
              holdSave('sandboxes', where(), `${sandbox().name}.toml does not read: ${errorText(error)}`)
            }
          }}
        />
      </div>
    </div>
  )
}

/** The build file next to the sandbox file, as text (written on Save, never built then). */
function BuildFile(props: { sandbox: SandboxEntry; set: (change: Partial<SandboxEntry>) => void }) {
  return (
    <Show
      when={props.sandbox.build !== undefined}
      fallback={
        <div class="flex items-center gap-3 p-5">
          <span class="text-label text-muted">No {props.sandbox.dockerfile} next to it yet.</span>
          <button type="button" class="button h-7" onClick={() => props.set({ build: buildStarter(props.sandbox.name) })}>
            Start one
          </button>
        </div>
      }
    >
      <div class="flex h-full min-h-0 flex-col">
        <p class="shrink-0 border-b border-line px-5 py-1.5 text-meta text-muted">
          Save writes it, never builds. The image needs python3: moka runs its worker with it.
        </p>
        <div class="min-h-0 flex-1">
          <TextEditor
            label={props.sandbox.dockerfile}
            filename={props.sandbox.dockerfile.includes('ockerfile') || props.sandbox.dockerfile.includes('ontainerfile') ? 'Dockerfile' : props.sandbox.dockerfile}
            value={props.sandbox.build ?? ''}
            onChange={(build) => props.set({ build })}
          />
        </div>
      </div>
    </Show>
  )
}

/**
 * The agent, asked from the editor: a setup session (its tab beside) gets
 * the request at once, about this sandbox (a new one when not saved yet);
 * it writes the files and builds, asking before each command.
 */
function AskAgent(props: { sandbox: SandboxEntry; known: boolean; hosts: string[]; onAsk: (host: string, sandbox: string | undefined, text: string) => void }) {
  const [text, setText] = createSignal('')
  const [host, setHost] = createSignal<string>()
  const on = () => (host() && props.hosts.includes(host()!) ? host()! : props.hosts[0])
  // Saved and shared: changed as it is; else the agent makes it under this name.
  const about = () => (props.known && props.sandbox.scope === 'global' ? props.sandbox.name : undefined)
  const send = () => {
    const request = text().trim()
    if (!request || !on()) return
    props.onAsk(on()!, about(), about() ? `Change the sandbox ${about()}: ${request}` : `Make a sandbox named ${props.sandbox.name}: ${request}`)
    setText('')
  }
  return (
    <div class="shrink-0 border-t border-line px-4 py-2.5">
      <Show
        when={props.hosts.length}
        fallback={<p class="text-small text-muted">The agent sets sandboxes up from a session: open one in a project, then come back.</p>}
      >
        <form
          class="flex items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault()
            send()
          }}
        >
          <Sparkles size={14} class="shrink-0 text-accent" />
          <input
            type="text"
            aria-label="Ask the agent"
            class="field h-8 min-w-0 flex-1"
            placeholder={about() ? `Ask the agent to change ${about()}: add ffmpeg, then rebuild` : 'Ask the agent to set it up: Python 3.12 and uv, network on'}
            value={text()}
            onInput={(event) => setText(event.currentTarget.value)}
          />
          <Show when={props.hosts.length > 1}>
            <select aria-label="On the machine" class="field h-8 w-40" value={on()} onChange={(event) => setHost(event.currentTarget.value)}>
              <For each={props.hosts}>{(one) => <option value={one}>{machineName(one)}</option>}</For>
            </select>
          </Show>
          <button type="submit" class="button-primary h-8" disabled={!text().trim()}>
            Ask
          </button>
        </form>
      </Show>
    </div>
  )
}

/** One folder the tools see: inside, from where, and how. */
function SeenRow(props: { seen: SeenPath }) {
  const tone = () =>
    props.seen.access === 'read-write' ? 'text-doing' : props.seen.access === 'read-only' ? 'text-done' : 'text-muted'
  return (
    <div class="flex h-8 items-center gap-3 border-line px-3 not-first:border-t">
      <span class="w-40 shrink-0 truncate font-mono text-small text-bright" title={props.seen.path}>
        {props.seen.path}
      </span>
      <span class="min-w-0 flex-1 truncate text-small text-text" title={props.seen.from}>
        {props.seen.from}
        <Show when={props.seen.added}>
          <span class="text-muted"> · added by this sandbox</span>
        </Show>
      </span>
      <span class={`shrink-0 font-mono text-meta ${tone()}`}>{props.seen.access}</span>
    </div>
  )
}

/** A container's image: built where, how to build it. */
function ImagePart(props: {
  sandbox: SandboxEntry
  images: { host: string; built: boolean | null }[]
  known: boolean
  agentHosts: string[]
  onAsk: (host: string, sandbox: string | undefined, text: string) => void
}) {
  const image = () => props.sandbox.image || 'python:3.12-slim'
  const command = (host: string) => {
    const machine = machines[host]
    const folder = host === 'local' ? loaded()?.folder : machine && 'folder' in machine ? machine.folder : undefined
    if (!folder) return undefined
    const relative = props.sandbox.scope === 'global' ? 'sandboxes' : `projects/${props.sandbox.project}/sandboxes`
    const argv = buildCommand(props.sandbox, `${folder}/${relative}`)
    return argv && shellLine(argv)
  }
  return (
    <>
      <div class="overflow-hidden rounded-ui border border-line">
        <Show when={props.images.length} fallback={<p class="px-3 py-2 text-small text-muted">{props.known ? 'No machine answered yet.' : 'Save it first: then each machine says whether it has the image.'}</p>}>
          <For each={props.images}>
            {(one) => (
              <div class="flex min-h-8 flex-col gap-1.5 border-line px-3 py-1.5 not-first:border-t">
                <div class="flex items-center gap-3">
                  <span class={`w-36 shrink-0 truncate text-small text-bright ${one.host === 'local' ? '' : 'font-mono'}`}>
                    {machineName(one.host)}
                  </span>
                  <span class="min-w-0 flex-1 truncate font-mono text-small text-text">{image()}</span>
                  <Show
                    when={one.built}
                    fallback={
                      <span class="flex shrink-0 items-center gap-1 text-small text-attention">
                        <TriangleAlert size={12} />
                        not built: sessions with it do not start
                      </span>
                    }
                  >
                    <span class="flex shrink-0 items-center gap-1 text-small text-done">
                      <Check size={12} />
                      built
                    </span>
                  </Show>
                </div>
                <Show when={one.built === false && command(one.host)}>
                  {(line) => (
                    <div class="flex items-center gap-2 pb-1">
                      <code class="min-w-0 flex-1 truncate rounded-ui bg-panel px-2 py-1 font-mono text-small text-text" title={line()}>
                        {line()}
                      </code>
                      <CopyButton text={line()} label="Copy the build command" class={SQUARE} />
                      <Show when={props.sandbox.scope === 'global' && props.agentHosts.includes(one.host)}>
                        <button
                          type="button"
                          class="button h-7"
                          title="A setup session builds it, asking before the command"
                          onClick={() =>
                            props.onAsk(one.host, props.sandbox.name, `Build the image of the sandbox ${props.sandbox.name}.`)
                          }
                        >
                          <Wrench size={13} />
                          Build with the agent
                        </button>
                      </Show>
                    </div>
                  )}
                </Show>
              </div>
            )}
          </For>
        </Show>
      </div>
    </>
  )
}

/** A new sandbox, before its type. */
function blank(name: string): SandboxEntry {
  return {
    name,
    scope: 'global',
    type: 'bubblewrap',
    description: '',
    network: false,
    image: '',
    dockerfile: '',
    run_args: [],
    instructions: '',
    rest: {},
  }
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
function duplicate(sandbox: SandboxEntry, taken: string[]): SandboxEntry {
  const name = freeName(`${sandbox.name}-copy`, taken)
  const copy: SandboxEntry = { ...clone(unwrap(sandbox)), name, scope: 'global' }
  delete copy.project
  // Built from a file: its own image and file. Pulled as it is (no build file): the same image.
  if (isContainer(copy.type) && copy.dockerfile) {
    copy.image = `moka-${name}`
    copy.dockerfile = `${name}.${BUILD_FILE_NAMES[copy.type]}`
    copy.build ??= buildStarter(name)
  }
  return copy
}

const SQUARE = 'flex size-7 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright'
