/**
 * Settings › Sandboxes: every sandbox of moka's config, shown whole (what
 * the tools inside see, the command moka runs, the image on each machine,
 * the sessions using it, the file itself), edited as the other moka parts
 * are (a draft, Save, then moka checks), or handed to the agent.
 */
import { Check, Copy, Monitor, RefreshCw, Server, Shield, TriangleAlert, Wrench } from 'lucide-solid'
import { createEffect, createSignal, For, Index, on, onMount, Show, untrack, type JSX } from 'solid-js'
import { createStore, reconcile, unwrap } from 'solid-js/store'
import {
  SANDBOX_TYPES,
  type HostState,
  type SandboxEntry,
  type SandboxMachine,
  type SandboxType,
  type SessionInfo,
} from '../../../core/events'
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
import {
  AddButton,
  clone,
  type ConfigFocus,
  drafts,
  Entry,
  Field,
  freeName,
  Lines,
  List,
  loaded,
  MokaPage,
  mokaProblems,
  Problem,
  Remove,
  saved,
  setDrafts,
  Sub,
  Text,
} from './MokaSettings'
import { Segmented, Toggle } from './SettingsPage'

const api = window.mokaccino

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
        error: failure.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''),
      }),
    )
}

const machineName = (host: string) => (host === 'local' ? 'This machine' : host)

/** A sandbox's file, relative to moka's config folder. */
function fileOf(sandbox: Pick<SandboxEntry, 'name' | 'scope' | 'project'>): string {
  return sandbox.scope === 'global' ? `sandboxes/${sandbox.name}.toml` : `projects/${sandbox.project}/sandboxes/${sandbox.name}.toml`
}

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
  /** Opened on a sandbox (from the right panel): that one unfolded. */
  focus?: ConfigFocus
}) {
  const [open, setOpen] = createSignal<number>()
  const sandboxes = () => drafts.sandboxes ?? []
  createEffect(on([() => props.focus, () => sandboxes().length], ([focus]) => {
    const index = focus ? sandboxes().findIndex((one) => one.name === focus.name && one.project === focus.project) : -1
    if (index >= 0) setOpen(index)
  }))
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
    setOpen(sandboxes().length - 1)
  }
  const general = () => {
    const known = new Set(sandboxes().map(fileOf))
    return mokaProblems('sandboxes').filter((problem) => !known.has(problem.file!))
  }
  const agentHosts = () => hosts().filter((host) => props.canAgent(host))
  return (
    <MokaPage
      part="sandboxes"
      title="Sandboxes"
      note="Where a session's tools run, apart from the rest of the machine. Pick one per session in the bar under the message box."
      file="sandboxes/"
      onSaved={() => {
        props.onSaved()
        // What was saved may have new images to look for.
        for (const host of hosts()) if (machines[host]) ask(host)
      }}
    >
      <Machines hosts={hosts()} />
      <List empty="No sandbox: every session's tools run on the machine itself." count={sandboxes().length}>
        <Index each={sandboxes()}>
          {(sandbox, index) => (
            <SandboxItem
              sandbox={sandbox()}
              index={index}
              open={open() === index}
              onToggle={() => setOpen(open() === index ? undefined : index)}
              onRemove={() => {
                setOpen(undefined)
                setDrafts('sandboxes', sandboxes().filter((_, at) => at !== index))
              }}
              onDuplicate={() => {
                const copy = duplicate(sandbox(), sandboxes().map((one) => one.name))
                setDrafts('sandboxes', sandboxes().length, copy)
                setOpen(sandboxes().length - 1)
              }}
              hosts={hosts()}
              sessions={props.sessions}
              agentHosts={agentHosts()}
              onAgent={props.onAgent}
            />
          )}
        </Index>
      </List>
      <For each={general()}>
        {(problem) => <Problem text={problem.file ? `${problem.file}: ${problem.message}` : problem.message} />}
      </For>
      <div class="flex flex-wrap items-center gap-2">
        <AddButton label="Add a sandbox" onClick={add} />
        <AgentButtons hosts={agentHosts()} label="Set up one with the agent" onPick={(host) => props.onAgent(host)} />
      </div>
      <Show when={!agentHosts().length}>
        <p class="text-small text-muted">
          The agent sets a sandbox up from a session: open one in a project of the machine it is for, then come back.
        </p>
      </Show>
    </MokaPage>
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

/** One sandbox: its line, and opened, what it does (Overview), its form (Edit) or its files (File). */
function SandboxItem(props: {
  sandbox: SandboxEntry
  index: number
  open: boolean
  onToggle: () => void
  onRemove: () => void
  onDuplicate: () => void
  hosts: string[]
  sessions: SessionInfo[]
  agentHosts: string[]
  onAgent: (host: string, sandbox?: string, text?: string) => void
}) {
  const [tab, setTab] = createSignal<'overview' | 'edit' | 'file'>('overview')
  const set = (change: Partial<SandboxEntry>) => setDrafts('sandboxes', props.index, change)
  const problems = () => mokaProblems('sandboxes').filter((problem) => problem.file === fileOf(props.sandbox))
  /** Saved under this name and scope: moka knows it (its image, its file). */
  const savedAs = () => saved.sandboxes?.find((one) => one.name === props.sandbox.name && fileOf(one) === fileOf(props.sandbox))
  const images = () =>
    props.hosts.flatMap((host) => {
      const machine = machines[host]
      if (!machine || 'loading' in machine || machine.error || !(props.sandbox.name in machine.images)) return []
      return [{ host, built: machine.images[props.sandbox.name] ?? null }]
    })
  const unbuilt = () => isContainer(props.sandbox.type) && images().some((image) => image.built === false)
  return (
    <Entry
      open={props.open}
      onToggle={props.onToggle}
      warn={problems().length > 0}
      summary={
        <>
          <Shield size={14} class="shrink-0 text-done" />
          <span class="w-36 shrink-0 truncate font-mono text-label text-bright">{props.sandbox.name || '…'}</span>
          <span class="w-24 shrink-0 truncate text-small text-text">{TYPE_LABELS[props.sandbox.type]}</span>
          <span class="min-w-0 flex-1 truncate text-small text-muted">
            {props.sandbox.description || (props.sandbox.scope === 'local' ? "one project's own" : '')}
          </span>
          <Show when={props.sandbox.scope === 'local'}>
            <span class="shrink-0 rounded-ui border border-line px-1.5 text-meta text-muted" title="This project's own sandbox">
              project
            </span>
          </Show>
          <span
            class={`shrink-0 font-mono text-meta ${props.sandbox.network ? 'text-doing' : 'text-muted'}`}
            title={props.sandbox.network ? 'The tools reach the network' : 'No network'}
          >
            {props.sandbox.network ? 'network' : 'offline'}
          </span>
          <Show when={unbuilt()}>
            <span class="shrink-0 font-mono text-meta text-attention" title="Its image is not built on every machine">
              not built
            </span>
          </Show>
        </>
      }
    >
      <div class="flex items-center gap-3">
        <Segmented
          label="View"
          value={tab()}
          options={[
            { value: 'overview', label: 'Overview' },
            { value: 'edit', label: 'Edit' },
            { value: 'file', label: 'File' },
          ]}
          onChange={(value) => setTab(value as 'overview' | 'edit' | 'file')}
        />
        <span class="flex-1" />
        <Show when={props.sandbox.scope === 'local'}>
          <span class="truncate text-small text-muted" title={loaded()?.sandboxFiles[fileOf(props.sandbox)]?.projectPath}>
            Only in {loaded()?.sandboxFiles[fileOf(props.sandbox)]?.projectPath ?? props.sandbox.project}
          </span>
        </Show>
      </div>
      <Show when={tab() === 'overview'}>
        <Overview
          sandbox={props.sandbox}
          images={images()}
          known={!!savedAs()}
          sessions={props.sessions.filter((session) => session.settings.sandbox === props.sandbox.name)}
          agentHosts={props.agentHosts}
          onAgent={props.onAgent}
        />
      </Show>
      <Show when={tab() === 'edit'}>
        <EditForm sandbox={props.sandbox} set={set} />
      </Show>
      <Show when={tab() === 'file'}>
        <FileView sandbox={props.sandbox} known={!!savedAs()} />
      </Show>
      <For each={problems()}>{(problem) => <Problem text={problem.message} />}</For>
      <Remove
        label="Remove"
        onClick={() => props.onRemove()}
        extra={
          <>
            <button type="button" class="button" onClick={() => props.onDuplicate()}>
              <Copy size={13} />
              Duplicate
            </button>
            <Show when={props.sandbox.scope === 'global' && savedAs()}>
              <AgentButtons
                hosts={props.agentHosts}
                label="Change with the agent"
                onPick={(host) => props.onAgent(host, props.sandbox.name)}
              />
            </Show>
          </>
        }
      />
    </Entry>
  )
}

/** What the sandbox does: where the tools run, what they see, its image, who uses it, moka's command. */
function Overview(props: {
  sandbox: SandboxEntry
  images: { host: string; built: boolean | null }[]
  known: boolean
  sessions: SessionInfo[]
  agentHosts: string[]
  onAgent: (host: string, sandbox?: string, text?: string) => void
}) {
  const picture = () => sandboxPicture(props.sandbox)
  const command = () => shellLine(sandboxCommand(props.sandbox))
  return (
    <div class="flex flex-col gap-3">
      <p class="text-label text-text">{picture().runs}</p>

      <Sub title="What the tools see" note="Nothing else of the machine is there." />
      <div class="overflow-hidden rounded-ui border border-line">
        <For each={picture().files}>{(seen) => <SeenRow seen={seen} />}</For>
      </div>

      <div class="grid grid-cols-2 gap-x-6 gap-y-3">
        <div class="flex flex-col gap-1">
          <Sub title="Network" />
          <p class={`text-label ${picture().network.on ? 'text-doing' : 'text-text'}`}>{picture().network.how}</p>
        </div>
        <div class="flex flex-col gap-1">
          <Sub title="Environment" />
          <p class="text-label text-text">{picture().environment.base}</p>
          <Show when={picture().environment.set.length || picture().environment.unset.length}>
            <ul class="flex flex-col font-mono text-small text-text">
              <For each={picture().environment.set}>
                {(variable) => (
                  <li class="truncate" title={variable.value === undefined ? "the host's value" : undefined}>
                    {variable.name}
                    <span class="text-muted">{variable.value === undefined ? ' (from the host)' : `=${variable.value}`}</span>
                  </li>
                )}
              </For>
              <For each={picture().environment.unset}>{(name) => <li class="text-muted line-through">{name}</li>}</For>
            </ul>
          </Show>
        </div>
        <div class="flex flex-col gap-1">
          <Sub title="Kept in" />
          <ul class="flex list-disc flex-col gap-0.5 pl-4 text-label text-text marker:text-muted">
            <For each={picture().isolation}>{(line) => <li>{line}</li>}</For>
          </ul>
        </div>
        <div class="flex flex-col gap-1">
          <Sub title="Limits" />
          <Show when={picture().limits.length} fallback={<p class="text-label text-muted">None set: the machine's own.</p>}>
            <ul class="flex flex-col gap-0.5 text-label text-text">
              <For each={picture().limits}>
                {(limit) => (
                  <li>
                    {limit.what} <span class="font-mono text-bright">{limit.value}</span>
                  </li>
                )}
              </For>
            </ul>
          </Show>
        </div>
      </div>

      <Show when={picture().other.length}>
        <Sub title="Other runtime flags" note="Passed as they are; not pictured above." />
        <ul class="flex flex-col font-mono text-small text-text">
          <For each={picture().other}>{(group) => <li>{group.join(' ')}</li>}</For>
        </ul>
      </Show>

      <Show when={props.sandbox.instructions}>
        <Sub title="Told to the model" note="While this sandbox is on." />
        <p class="text-label whitespace-pre-wrap text-text">{props.sandbox.instructions}</p>
      </Show>

      <Show when={isContainer(props.sandbox.type)}>
        <ImagePart sandbox={props.sandbox} images={props.images} known={props.known} agentHosts={props.agentHosts} onAgent={props.onAgent} />
      </Show>

      <Sub title="Used by" note="Sessions set to it. A change applies when each restarts." />
      <Show when={props.sessions.length} fallback={<p class="text-label text-muted">No session.</p>}>
        <ul class="flex flex-col gap-0.5 text-label text-text">
          <For each={props.sessions}>
            {(session) => (
              <li class="flex items-center gap-2">
                <span class="min-w-0 truncate">{session.title || 'New session'}</span>
                <span class="shrink-0 font-mono text-meta text-muted">
                  {session.project.host === 'local' ? '' : `${session.project.host}:`}
                  {session.project.path.split('/').filter(Boolean).at(-1)}
                </span>
                <Show when={session.stale}>
                  <span class="shrink-0 text-meta text-attention">restart to apply</span>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <details class="group">
        <summary class="cursor-pointer text-small text-muted hover:text-text">The command moka runs the tools with</summary>
        <div class="mt-2 flex flex-col gap-1.5">
          <CodeBlock lang="shellscript" text={command()} class="[&_pre]:break-all [&_pre]:whitespace-pre-wrap" />
          <p class="text-meta text-muted">
            &lt;project&gt; is the session's project folder; &lt;moka&gt; moka's own files. Read from the file as moka reads it.
          </p>
        </div>
      </details>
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
  onAgent: (host: string, sandbox?: string, text?: string) => void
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
      <Sub title="Image" note={props.sandbox.dockerfile ? `built from ${props.sandbox.dockerfile}` : 'not built by you: pulled as it is'} />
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
                      <CopyButton text={line()} label="Copy the build command" />
                      <Show when={props.sandbox.scope === 'global' && props.agentHosts.includes(one.host)}>
                        <button
                          type="button"
                          class="button h-7"
                          title="A setup session builds it, asking before the command"
                          onClick={() =>
                            props.onAgent(one.host, props.sandbox.name, `Build the image of the sandbox ${props.sandbox.name}.`)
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

/** The form. */
function EditForm(props: { sandbox: SandboxEntry; set: (change: Partial<SandboxEntry>) => void }) {
  const container = () => isContainer(props.sandbox.type)
  /** The build file is next to the sandbox file: its text is edited here. */
  const local = () => container() && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(props.sandbox.dockerfile)
  return (
    <div class="grid grid-cols-2 gap-3">
      <Field label="Name" note="Picked by this name in sessions: renaming leaves theirs behind.">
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
      <div class="col-span-2 flex items-center gap-3">
        <div class="flex min-w-0 flex-1 flex-col">
          <span class="text-small text-muted">Network</span>
          <span class="text-meta text-muted">
            Off: nothing outside is reachable (no package downloads, no APIs). On: the tools reach what the machine reaches.
          </span>
        </div>
        <Toggle on={props.sandbox.network} label="Network" onChange={(network) => props.set({ network })} />
      </div>
      <Show when={container()}>
        <Field label="Image" note="What runs, and what the build makes.">
          <Text label="Image" mono placeholder="python:3.12-slim" value={props.sandbox.image} onInput={(image) => props.set({ image })} />
        </Field>
        <Field label="Build file" note="Next to the sandbox file. Empty: the image is pulled, never built.">
          <Text
            label="Build file"
            mono
            placeholder={`${props.sandbox.name}.${BUILD_FILE_NAMES[props.sandbox.type as 'podman' | 'docker']}`}
            value={props.sandbox.dockerfile}
            onInput={(dockerfile) => props.set({ dockerfile })}
          />
        </Field>
      </Show>
      <Field
        label="Runtime flags"
        note={
          container()
            ? `One argument per line, added to ${props.sandbox.type} run: -v /host:/inside:ro, --env NAME=value, --memory 4g, --userns=keep-id…`
            : 'One argument per line, added to bwrap: --ro-bind /host /inside, --setenv NAME value…'
        }
        wide
      >
        <Lines
          label="Runtime flags"
          rows={4}
          placeholder={container() ? '--userns=keep-id\n-v\n/data:/data:ro' : '--ro-bind\n/opt/tools\n/opt/tools'}
          value={props.sandbox.run_args}
          onChange={(run_args) => props.set({ run_args })}
        />
      </Field>
      <Field label="Told to the model" note="While this sandbox is on: what is installed, what is not reachable." wide>
        <textarea
          aria-label="Told to the model"
          rows={3}
          class="field w-full resize-y py-1.5 text-label leading-relaxed"
          value={props.sandbox.instructions}
          onInput={(event) => props.set({ instructions: event.currentTarget.value })}
        />
      </Field>
      <Show when={local()}>
        <Field
          label={`Build file: ${props.sandbox.dockerfile}`}
          note="Saving writes it, never builds: build it from Overview, or with the agent. The image needs python3 (moka runs its worker with it)."
          wide
        >
          <Show
            when={props.sandbox.build !== undefined}
            fallback={
              <div class="flex items-center gap-2">
                <span class="text-small text-muted">No such file next to it yet.</span>
                <button type="button" class="button h-7" onClick={() => props.set({ build: buildStarter(props.sandbox.name) })}>
                  Start one
                </button>
              </div>
            }
          >
            <textarea
              aria-label="Build file"
              spellcheck={false}
              rows={12}
              class="field w-full resize-y py-1.5 font-mono text-small leading-snug"
              value={props.sandbox.build ?? ''}
              onInput={(event) => props.set({ build: event.currentTarget.value })}
            />
          </Show>
        </Field>
      </Show>
    </div>
  )
}

/** The files as they are on disk (the saved ones: a draft is not written yet). */
function FileView(props: { sandbox: SandboxEntry; known: boolean }) {
  const file = () => (props.known ? loaded()?.sandboxFiles[fileOf(props.sandbox)] : undefined)
  // By its file: a project's own of a global one's name has its own build file.
  const savedBuild = () => saved.sandboxes?.find((one) => fileOf(one) === fileOf(props.sandbox))?.build
  return (
    <Show when={file()} fallback={<p class="text-label text-muted">Not saved yet: Save writes its file.</p>}>
      {(shown) => (
        <div class="flex flex-col gap-2">
          <FileHead path={`${loaded()?.folder}/${shown().file}`} text={shown().text} />
          <CodeBlock lang="toml" text={shown().text} />
          <Show when={shown().buildFile}>
            {(build) => (
              <>
                <FileHead
                  path={build().startsWith('/') ? build() : `${loaded()?.folder}/${build()}`}
                  text={savedBuild() ?? ''}
                />
                <Show when={savedBuild() !== undefined} fallback={<p class="text-label text-muted">This file does not exist yet.</p>}>
                  <CodeBlock lang="dockerfile" text={savedBuild()!} />
                </Show>
              </>
            )}
          </Show>
        </div>
      )}
    </Show>
  )
}

function FileHead(props: { path: string; text: string }) {
  return (
    <div class="flex items-center gap-2 pt-1">
      <span class="min-w-0 flex-1 truncate font-mono text-small text-muted" title={props.path}>
        {props.path}
      </span>
      <CopyButton text={props.path} label="Copy the path" />
    </div>
  )
}

function CopyButton(props: { text: string; label: string }) {
  const [done, setDone] = createSignal(false)
  return (
    <button
      type="button"
      class="flex size-7 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-bright"
      title={props.label}
      aria-label={props.label}
      onClick={() => {
        void api.copy(props.text)
        setDone(true)
        setTimeout(() => setDone(false), 1200)
      }}
    >
      <Show when={done()} fallback={<Copy size={13} />}>
        <Check size={13} class="text-accent" />
      </Show>
    </button>
  )
}

/** "… with the agent": one button where one machine can, one per machine where several can. */
function AgentButtons(props: { hosts: string[]; label: string; onPick: (host: string) => void }): JSX.Element {
  return (
    <For each={props.hosts}>
      {(host) => (
        <button
          type="button"
          class="button"
          title="A setup session: the agent writes the files and builds the image, asking before each command"
          onClick={() => props.onPick(host)}
        >
          <Wrench size={13} />
          {props.label}
          {props.hosts.length > 1 ? ` on ${host === 'local' ? 'this machine' : host}` : ''}…
        </button>
      )}
    </For>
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
