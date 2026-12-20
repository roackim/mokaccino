/**
 * The sandboxes as a list (FOUNDATIONAL_DECISIONS.md, 2026-12-15,
 * "Sandboxes, redesigned"): the Sandboxes panel's and Settings › Sandboxes'
 * (the same list, the same menu). A row is coloured by its state (green:
 * ready; yellow: something to do; red: refused or failed), with its
 * image's size; unfolded, its files, each opened as a tab. A click opens
 * its tab; a right-click, all that can be done to it.
 */
import { ChevronDown, ChevronRight, FileCode, Globe, Shield } from 'lucide-solid'
import { createSignal, For, Show } from 'solid-js'
import { MOKA_FILES, projectKey, type Project, type SandboxEntry } from '../../../shared'
import { isContainer } from '../../../shared/sandbox-view'
import { api } from '../api'
import { defaultSandbox } from '../default-sandboxes'
import { copyToProject, entryFile, loaded, mokaProblems } from '../moka-config'
import { ask, call } from '../notices'
import type { SandboxApp } from '../sandbox-app'
import { buildKey, builds } from '../sandbox-builds'
import { actAsked } from '../sandbox-control'
import { duplicateSandbox, removeSandbox, sandboxId } from '../sandbox-edits'
import { imageOf } from '../sandbox-machines'
import { hasContainers } from '../sandbox-runs'
import { sizeText } from '../views'
import { ContextMenu, type MenuItem } from './ContextMenu'
import { editorKey, isDirty } from './Editor'

/** A sandbox's state, as its row's tag shows it (and its shield, when it does not run). */
export type SandboxMark = 'ready' | 'todo' | 'failed' | 'building' | 'unknown'

/** Its own file or its Containerfile has unsaved changes. */
function unsaved(id: string): boolean {
  const buildFile = loaded()?.sandboxFiles[id]?.buildFile
  return isDirty(editorKey(MOKA_FILES, id)) || (!!buildFile && isDirty(editorKey(MOKA_FILES, buildFile)))
}

/** What it waits on (its mark 'todo'), in a few words: its file unsaved, its image not built or older than its files, its container older than its image. */
export function todoWords(app: SandboxApp, sandbox: SandboxEntry, project: Project | undefined): string {
  const id = sandboxId(sandbox)
  if (unsaved(id)) return 'unsaved'
  const image = isContainer(sandbox.type) && sandbox.dockerfile ? imageOf(project?.host ?? 'local', sandbox.name) : undefined
  if (image && !image.present) return 'not built'
  if (image?.stale) return 'outdated'
  return 'needs a restart'
}

/** Its state in `project` (its machine): refused by moka or its build failed, something to do (unsaved, not built, stale, outdated), building, or ready. */
function sandboxMark(app: SandboxApp, sandbox: SandboxEntry, project: Project | undefined): SandboxMark {
  const id = sandboxId(sandbox)
  const host = project?.host ?? 'local'
  if (mokaProblems('sandboxes').some((problem) => problem.file === entryFile('sandboxes', sandbox))) return 'failed'
  const build = builds[buildKey(id, host)]
  const image = isContainer(sandbox.type) && sandbox.dockerfile ? imageOf(host, sandbox.name) : undefined
  const rebuilt = !!build && !!image?.present && !!image.created && image.created > build.started
  if (build?.code === null) return 'building'
  if (build && build.code !== 0 && !rebuilt) return 'failed'
  if (unsaved(id)) return 'todo'
  if (isContainer(sandbox.type) && sandbox.dockerfile) {
    if (image === undefined) return 'unknown'
    if (image && (!image.present || image.stale)) return 'todo'
  }
  if (project && app.control.changed(project, sandbox.name)) return 'todo'
  return 'ready'
}

/** What a sandbox's shield says in a project: it runs (or runs the old one), or not, or what keeps it from running. */
export type ShieldState = 'running' | 'outdated' | 'building' | 'failed' | 'todo' | 'stopped'

/**
 * Its shield's state in `project` (FOUNDATIONAL_DECISIONS.md, 2026-12-16):
 * green only while it runs there; yellow while it runs the old one, or,
 * stopped, when something waits (unsaved, not built, stale); red refused
 * or its build failed; blue building; else a muted outline.
 */
export function shieldState(app: SandboxApp, sandbox: SandboxEntry, project: Project | undefined): ShieldState {
  const mark = sandboxMark(app, sandbox, project)
  if (mark === 'failed' || mark === 'building') return mark
  if (project && app.control.active(project, sandbox.name, sandbox.type)) return app.control.changed(project, sandbox.name) ? 'outdated' : 'running'
  return mark === 'todo' ? 'todo' : 'stopped'
}

/** The shield's classes: its tone, filled while it runs. */
export const SHIELD_LOOK: Record<ShieldState, string> = {
  running: 'text-done fill-current/35',
  outdated: 'text-attention fill-current/35',
  building: 'text-doing',
  failed: 'text-failed',
  todo: 'text-attention',
  stopped: 'text-muted',
}

/** The state in words, for a tooltip ("gpu: running"); bubblewrap, which has no container, is active or not; `todo`: what it waits on. */
export function shieldWords(state: ShieldState, type: string | undefined, todo?: string): string {
  const container = hasContainers(type)
  if (state === 'running') return container ? 'running' : 'active'
  if (state === 'outdated') return `${container ? 'running' : 'active'}, needs a restart`
  if (state === 'building') return 'building'
  if (state === 'failed') return 'failed'
  return `${container ? 'stopped' : 'inactive'}${state === 'todo' && todo ? `, ${todo}` : ''}`
}

type Act =
  | 'run'
  | 'terminal'
  | 'start'
  | 'restart'
  | 'stop'
  | 'build'
  | 'ask'
  | 'toml'
  | 'build-file'
  | 'duplicate'
  | 'copy'
  | 'reveal'
  | 'remove'

/** No leading, trailing or consecutive separators in a menu. */
function separated(items: (MenuItem<Act> | 'line')[]): (MenuItem<Act> | 'line')[] {
  const result: (MenuItem<Act> | 'line')[] = []
  for (const item of items) {
    if (item === 'line' && (result.length === 0 || result.at(-1) === 'line')) continue
    result.push(item)
  }
  if (result.at(-1) === 'line') result.pop()
  return result
}

/** Everything that can be done to a sandbox, from the project on screen: its menu (a row's right-click, a shield's). */
export function SandboxMenu(props: {
  app: SandboxApp
  sandbox: SandboxEntry
  project: Project | undefined
  x: number
  y: number
  onClose: () => void
  /** A shield's (the sidebar's, the strip's, a chat's picker): what it runs only, no editing nor managing. */
  quick?: boolean
}) {
  const id = () => sandboxId(props.sandbox)
  const file = () => loaded()?.sandboxFiles[id()]
  const here = () => props.project && defaultSandbox(props.project) === props.sandbox.name
  const active = () => !!props.project && props.app.control.active(props.project, props.sandbox.name, props.sandbox.type)
  const container = () => isContainer(props.sandbox.type)
  const image = () => (props.project ? imageOf(props.project.host, props.sandbox.name) : undefined)
  /** It can start: no container, or its image built (not known yet: offered). */
  const startable = () => !container() || image()?.present !== false
  /** A terminal opens in the project on screen, in a sandbox that runs. */
  const terminal = () => {
    const shown = props.app.project()
    return active() && !!shown && !!props.project && projectKey(shown) === projectKey(props.project)
  }
  const name = (path: string) => path.slice(path.lastIndexOf('/') + 1)
  const buildFile = () => (file()?.buildFile && !file()!.buildFile!.startsWith('/') ? file()!.buildFile! : undefined)
  const items = (): (MenuItem<Act> | 'line')[] => separated([
    // What it runs first: Start, or Stop and Restart.
    ...(props.project
      ? active()
        ? [
            { label: 'Stop', act: 'stop' as const },
            { label: 'Restart', act: 'restart' as const },
          ]
        : startable()
          ? [{ label: 'Start', act: 'start' as const }]
          : []
      : []),
    ...(terminal() ? [{ label: 'New terminal', act: 'terminal' as const }] : []),
    ...(container() && props.sandbox.dockerfile && props.project
      ? [{ label: image()?.present ? 'Rebuild the image' : 'Build the image', act: 'build' as const }]
      : []),
    'line' as const,
    ...(props.project && !here() ? [{ label: `Use for ${name(props.project.path)}`, act: 'run' as const }] : []),
    ...(props.quick
      ? []
      : [
          ...(props.project ? [{ label: 'Edit with an agent…', act: 'ask' as const }] : []),
          { label: `Edit ${name(id())}`, act: 'toml' as const },
          ...(buildFile() ? [{ label: `Edit ${name(buildFile()!)}`, act: 'build-file' as const }] : []),
          'line' as const,
          { label: 'Duplicate', act: 'duplicate' as const },
          ...(props.sandbox.scope === 'global' && props.project ? [{ label: 'Copy to this project', act: 'copy' as const }] : []),
          { label: 'Show in the file manager', act: 'reveal' as const },
          'line' as const,
          { label: 'Remove…', act: 'remove' as const, danger: true },
        ]),
  ])
  const act = (what: Act) => {
    // Read before closing: closed, the menu is gone, and what it was given with it (a stale read, the action lost).
    const app = props.app
    const project = props.project
    const sandbox = props.sandbox
    const sandboxFile = id()
    const built = buildFile()
    props.onClose()
    if (what === 'run' && project) void app.runIn(project, sandbox.name)
    else if (what === 'terminal') app.terminal(sandbox.name)
    else if ((what === 'start' || what === 'restart' || what === 'stop') && project) void actAsked(app.control, project, sandbox.name, sandbox.type, what)
    else if (what === 'build' && project) app.build(project, sandboxFile)
    else if (what === 'ask' && project) app.ask(project, sandboxFile, '')
    else if (what === 'toml') app.openFile(sandboxFile, true)
    else if (what === 'build-file' && built) app.openFile(built, true)
    else if (what === 'duplicate') {
      // Saved at once under a free name, its file opened.
      void duplicateSandbox(sandbox, app.saved).then((done) => {
        if (done.error || !done.id) return void call(Promise.reject(new Error(done.error ?? 'not saved')), 'Not duplicated')
        app.openFile(done.id, true)
      })
    }
    else if (what === 'copy' && project)
      void call(copyToProject('sandboxes', sandbox, project, app.saved), 'Could not copy it').then((focus) => {
        if (focus) app.openFile(entryFile('sandboxes', { name: focus.name, scope: 'local', project: focus.project }), true)
      })
    else if (what === 'reveal') {
      const folder = loaded()?.folder
      if (folder) void call(api.reveal(`${folder}/${sandboxFile.slice(0, sandboxFile.lastIndexOf('/'))}`), 'Could not open it')
    } else if (what === 'remove')
      void ask(`Remove the sandbox ${sandbox.name}? Its file is kept aside as .removed.`, 'Remove').then(async (yes) => {
        if (!yes) return
        const error = await removeSandbox(sandboxFile, app.saved)
        if (error) void call(Promise.reject(new Error(error)), 'Not removed')
        else app.gone(sandboxFile)
      })
  }
  return <ContextMenu x={props.x} y={props.y} items={items()} onAct={act} onClose={() => props.onClose()} />
}

/** A sandbox's row: its state's colour, its name, its network, its size; unfolded, its files. */
export function SandboxRow(props: {
  app: SandboxApp
  sandbox: SandboxEntry
  project: Project | undefined
  /** Replaced in the project by its own (a global one). */
  dim?: boolean
  /** The file tab shown (a path in moka's config). */
  currentFile?: string
}) {
  const [open, setOpen] = createSignal(false)
  const [menu, setMenu] = createSignal<{ x: number; y: number }>()
  const id = () => sandboxId(props.sandbox)
  const mark = () => sandboxMark(props.app, props.sandbox, props.project)
  const image = () => (props.project ? imageOf(props.project.host, props.sandbox.name) : imageOf('local', props.sandbox.name))
  const files = () => {
    const file = loaded()?.sandboxFiles[id()]
    return [id(), ...(file?.buildFile && !file.buildFile.startsWith('/') ? [file.buildFile] : [])]
  }
  const tag = () => {
    const now = mark()
    if (now === 'failed') return { text: 'failed', tone: 'text-failed border-failed/40' }
    if (now === 'building') return { text: 'building', tone: 'text-doing border-doing/40' }
    if (now === 'todo') return { text: todoWords(props.app, props.sandbox, props.project), tone: 'text-attention border-attention/40' }
    return undefined
  }
  return (
    <div class={props.dim ? 'opacity-45' : ''}>
      <div
        class="group/row flex h-7 items-center pr-3 hover:bg-raised"
        onContextMenu={(event) => {
          event.preventDefault()
          setMenu({ x: event.clientX, y: event.clientY })
        }}
      >
        <button
          type="button"
          class="flex h-full w-6 shrink-0 items-center justify-center pl-1.5 text-muted hover:text-text"
          aria-label={open() ? 'Fold' : 'Its files'}
          onClick={() => setOpen(!open())}
        >
          {open() ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        </button>
        <button
          type="button"
          data-sandbox={props.sandbox.name}
          class="flex h-full min-w-0 flex-1 items-center gap-2 text-left"
          title={props.dim ? `${props.sandbox.name}: replaced in this project by its own` : props.sandbox.description || props.sandbox.name}
          onClick={() => setOpen(!open())}
        >
          <Shield size={14} class={`shrink-0 ${SHIELD_LOOK[shieldState(props.app, props.sandbox, props.project)]}`} />
          <span class="min-w-0 truncate text-label text-text">{props.sandbox.name}</span>
          <Show when={props.sandbox.network}>
            <Globe size={12} class="shrink-0 text-muted" aria-label="Network on" />
          </Show>
          <Show when={props.sandbox.type === 'bubblewrap' && props.sandbox.name !== 'bubblewrap'}>
            <span class="shrink-0 text-meta text-muted">bwrap</span>
          </Show>
          {/* Its marks, whole (its size only when nothing is said): the name is cut first when the panel is narrow. */}
          <span class="ml-auto flex h-4 shrink-0 flex-wrap items-center justify-end gap-x-1 overflow-hidden">
            <Show when={tag()}>
              {(shown) => <span class={`shrink-0 rounded-ui border px-1 text-meta leading-4 ${shown().tone}`}>{shown().text}</span>}
            </Show>
            <Show when={!tag() && image()?.present && image()?.size}>
              <span class="shrink-0 pl-1 text-right font-mono text-meta text-muted">{sizeText(image()!.size!)}</span>
            </Show>
          </span>
        </button>
      </div>
      <Show when={open()}>
        <For each={files()}>
          {(path) => (
            <button
              type="button"
              class={`flex h-7 w-full items-center gap-2 pr-3 pl-[46px] text-left text-label hover:bg-raised ${props.currentFile === path ? 'bg-raised text-bright' : 'text-text'}`}
              onClick={() => props.app.openFile(path)}
              onDblClick={() => props.app.openFile(path, true)}
            >
              <FileCode size={14} class="shrink-0 text-muted" />
              <span class="min-w-0 truncate">{path.slice(path.lastIndexOf('/') + 1)}</span>
              <Show when={isDirty(editorKey(MOKA_FILES, path))}>
                <span class="ml-auto size-1.5 shrink-0 rounded-full bg-attention" aria-label="unsaved" />
              </Show>
            </button>
          )}
        </For>
      </Show>
      <Show when={menu()}>
        {(at) => (
          <SandboxMenu
            app={props.app}
            sandbox={props.sandbox}
            project={props.project}
            x={at().x}
            y={at().y}
            onClose={() => setMenu(undefined)}
          />
        )}
      </Show>
    </div>
  )
}
