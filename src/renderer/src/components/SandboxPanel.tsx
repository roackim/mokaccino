/**
 * The Sandboxes panel (FOUNDATIONAL_DECISIONS.md, 2026-12-15, "Sandboxes,
 * redesigned"): on top, what the project runs in (switched there), and
 * that sandbox's three steps with what needs doing; then every sandbox
 * the project can use (its own first, then the global ones), each with its
 * files; then the disk the old images take. The shield after a project's
 * name in the sidebar opens the top part alone, as a popover.
 */
import { FileCode, HardDrive, MessageSquare, Shield, ShieldOff, Trash2 } from 'lucide-solid'
import { createSignal, For, onMount, Show } from 'solid-js'
import { MOKA_FILES, SANDBOX_TYPES, type Prefs, type Project, type SandboxEntry } from '../../../shared'
import { defaultSandbox } from '../default-sandboxes'
import { load, loaded, saved } from '../moka-config'
import { call } from '../notices'
import type { SandboxApp } from '../sandbox-app'
import { sandboxDraft, sandboxId } from '../sandbox-edits'
import { imagesSize, knowMachine, oldImages, removeOldImages } from '../sandbox-machines'
import { editorKey, isDirty } from './Editor'
import { LifeLines, useLife } from './SandboxLife'
import { SandboxRow, SHIELD_LOOK, shieldState } from './SandboxList'
import { Header, Row, Section, Segmented, Toggle } from './ui/settings'
import { Loading } from './ui/Loading'

/** The project's own sandboxes (in its folder of moka's config). */
const ownSandboxes = (project: Project): SandboxEntry[] =>
  (saved.sandboxes ?? []).filter((one) => one.scope === 'local' && loaded()?.sandboxFiles[sandboxId(one)]?.projectPath === project.path)

const globalSandboxes = (): SandboxEntry[] => (saved.sandboxes ?? []).filter((one) => one.scope !== 'local')

/** The sandbox `name` as `project` sees it: its own first, as moka. */
export const sandboxIn = (project: Project, name: string): SandboxEntry | undefined =>
  ownSandboxes(project).find((one) => one.name === name) ?? globalSandboxes().find((one) => one.name === name)

/**
 * What `project` runs in, switched here, and that sandbox's three steps
 * (what needs doing lit, its actions with it); `onOpen`: its tab.
 */
export function RunsIn(props: { app: SandboxApp; project: Project; onFile?: () => void; currentFile?: string }) {
  const name = () => defaultSandbox(props.project)
  const sandbox = () => (name() ? sandboxIn(props.project, name()!) : undefined)
  const [saving, setSaving] = createSignal(false)
  const choices = () => {
    const own = ownSandboxes(props.project)
    return [...own, ...globalSandboxes().filter((one) => !own.some((mine) => mine.name === one.name))].map((one) => one.name)
  }
  const choose = async (value: string) => {
    setSaving(true)
    await props.app.runIn(props.project, value || null)
    setSaving(false)
  }
  return (
    <div class="flex flex-col gap-2">
      <label class="flex items-center gap-2">
        <span class="flex shrink-0 items-center">
          <Show when={name()} fallback={<ShieldOff size={14} class="shrink-0 text-failed" aria-label="No sandbox" />}>
            <Shield
              size={14}
              class={`shrink-0 ${sandbox() ? SHIELD_LOOK[shieldState(props.app, sandbox()!, props.project)] : 'text-failed'}`}
              aria-label="A sandbox"
            />
          </Show>
        </span>
        <select
          aria-label="The sandbox the project runs in"
          class="field h-7 min-w-0 flex-1"
          disabled={name() === undefined || saving()}
          onChange={(event) => void choose(event.currentTarget.value)}
        >
          {/* Each option says whether it is chosen: a select's value set before its options came would be lost. */}
          <option value="" selected={!name()}>
            No sandbox
          </option>
          <For each={choices()}>
            {(one) => (
              <option value={one} selected={one === name()}>
                {one}
              </option>
            )}
          </For>
          <Show when={name() && !choices().includes(name()!)}>
            <option value={name()!} selected>
              {name()} (missing)
            </option>
          </Show>
        </select>
      </label>
      <Show when={sandbox()} keyed>
        {(entry) => <Steps app={props.app} project={props.project} id={sandboxId(entry)} onFile={props.onFile} currentFile={props.currentFile} />}
      </Show>
    </div>
  )
}

function Steps(props: { app: SandboxApp; project: Project; id: string; onFile?: () => void; currentFile?: string }) {
  const steps = useLife({
    id: () => props.id,
    sandbox: () => sandboxDraft(props.id)!,
    project: () => props.project,
    // eslint-disable-next-line solid/reactivity -- the app's actions, the same for the view's life
    app: props.app,
  })
  // Its files under the strip: its own (gpu.toml) and its build file (Containerfile), each a click from its editor.
  const files = () => {
    const file = loaded()?.sandboxFiles[props.id]
    return [props.id, ...(file?.buildFile && !file.buildFile.startsWith('/') ? [file.buildFile] : [])]
  }
  const open = (path: string) => {
    props.app.openFile(path, true)
    props.onFile?.()
  }
  return (
    <Show when={sandboxDraft(props.id)}>
      <LifeLines steps={steps()} onOpenPort={props.project.host === 'local' ? props.app.openPort : undefined} />
      {/* As the file tree's rows. */}
      <div class="-mx-1.5 flex flex-col">
        <For each={files()}>
          {(path) => (
            <button
              type="button"
              class={`flex h-7 w-full min-w-0 items-center gap-2 rounded-ui px-1.5 text-left text-label hover:bg-raised ${props.currentFile === path ? 'bg-raised text-bright' : 'text-text'}`}
              title={path}
              onClick={() => open(path)}
            >
              <FileCode size={14} class="shrink-0 text-muted" />
              <span class="min-w-0 truncate">{path.slice(path.lastIndexOf('/') + 1)}</span>
              <Show when={isDirty(editorKey(MOKA_FILES, path))}>
                <span class="ml-auto size-1.5 shrink-0 rounded-full bg-attention" aria-label="unsaved" />
              </Show>
            </button>
          )}
        </For>
        <button
          type="button"
          class="flex h-7 w-full min-w-0 items-center gap-2 rounded-ui px-1.5 text-left text-label text-muted hover:bg-raised hover:text-text"
          onClick={() => {
            props.app.ask(props.project, props.id, '')
            props.onFile?.()
          }}
        >
          <MessageSquare size={14} class="shrink-0" />
          <span class="min-w-0 truncate">Edit with an agent</span>
        </button>
      </div>
    </Show>
  )
}

export function SandboxPanel(props: {
  app: SandboxApp
  project: Project
  /** The sandbox file shown (a path in moka's config). */
  currentFile?: string
}) {
  void load()
  // Each row's image, built or not (its tag), from the project's machine.
  onMount(() => knowMachine(props.project.host))
  const own = () => ownSandboxes(props.project)
  const old = () => oldImages(props.project.host)
  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Heading>Project</Heading>
      <div class="border-b border-line px-3 pt-1 pb-3">
        <RunsIn app={props.app} project={props.project} currentFile={props.currentFile} />
      </div>
      <Show when={saved.sandboxes} fallback={<Loading label="Reading the sandboxes" class="h-48" />}>
        <Show when={own().length}>
          <Heading>Local</Heading>
          <For each={own()}>
            {(sandbox) => (
              <SandboxRow
                app={props.app}
                sandbox={sandbox}
                project={props.project}
                currentFile={props.currentFile}
              />
            )}
          </For>
        </Show>
        <Heading>Global</Heading>
        <Show when={globalSandboxes().length} fallback={<p class="px-4 py-1 text-small text-muted">None yet.</p>}>
          <For each={globalSandboxes()}>
            {(sandbox) => (
              <SandboxRow
                app={props.app}
                sandbox={sandbox}
                project={props.project}
                dim={own().some((one) => one.name === sandbox.name)}
                currentFile={props.currentFile}
              />
            )}
          </For>
        </Show>
        <Show when={old().length}>
          <Heading>Disk</Heading>
          <div class="flex h-7 items-center gap-2 pr-3 pl-4 text-small text-muted">
            <HardDrive size={13} />
            <span class="min-w-0 flex-1 truncate">
              {old().length} old {old().length === 1 ? 'image' : 'images'} · {imagesSize(old())}
            </span>
            <button
              type="button"
              class="button h-6 px-2 text-small"
              onClick={() => void call(removeOldImages(props.project.host, null), 'Not removed')}
            >
              <Trash2 size={12} />
              Remove
            </button>
          </div>
        </Show>
      </Show>
    </div>
  )
}

function Heading(props: { children: string }) {
  return <div class="pt-3 pr-3 pb-0.5 pl-4 text-meta font-medium tracking-wide text-muted uppercase">{props.children}</div>
}

/**
 * Settings › Sandboxes: what is the same for every sandbox (stopped when
 * mokaccino quits, the images rebuilds leave behind, the backend a new one
 * starts with), and the same list as the panel's: a row opens its tab.
 */
export function SandboxesSettings(props: { app: SandboxApp; prefs: Prefs; onChange: (change: Partial<Prefs>) => void }) {
  void load()
  onMount(() => knowMachine('local'))
  const old = () => oldImages('local')
  return (
    <>
      <Header title="Sandboxes" />
      <Section>
        <Row label="When mokaccino quits">
          <Segmented
            label="When mokaccino quits"
            value={props.prefs.stopSandboxesOnQuit ? 'stop' : 'leave'}
            options={[
              { value: 'stop', label: 'Stop them' },
              { value: 'leave', label: 'Leave them' },
            ]}
            onChange={(value) => props.onChange({ stopSandboxesOnQuit: value === 'stop' })}
          />
        </Row>
        <Row label="Remove the old image after a rebuild">
          <Toggle
            on={props.prefs.pruneOldImages}
            label="Remove the old image after a rebuild"
            onChange={(on) => props.onChange({ pruneOldImages: on })}
          />
        </Row>
        <Row
          label="Old images"
          description={old().length ? `${old().length} on this machine · ${imagesSize(old())}` : 'None on this machine'}
        >
          <button
            type="button"
            class="button h-8"
            disabled={!old().length}
            onClick={() => void call(removeOldImages('local', null), 'Not removed')}
          >
            <Trash2 size={13} />
            Remove
          </button>
        </Row>
        <Row label="A new sandbox starts as">
          <Segmented
            label="A new sandbox starts as"
            value={props.prefs.newSandboxType}
            // Automatic: podman, else docker, else bubblewrap, as this machine has them (a container first: its own tools).
            options={[{ value: '', label: 'Automatic' }, ...SANDBOX_TYPES.map((type) => ({ value: type, label: type }))]}
            onChange={(value) => props.onChange({ newSandboxType: value as Prefs['newSandboxType'] })}
          />
        </Row>
      </Section>
      <Section title="Global">
        <Show when={saved.sandboxes} fallback={<Loading label="Reading the sandboxes" class="h-32" />}>
          <div class="py-1">
            <For each={globalSandboxes()}>{(sandbox) => <SandboxRow app={props.app} sandbox={sandbox} project={undefined} />}</For>
          </div>
        </Show>
      </Section>
    </>
  )
}
