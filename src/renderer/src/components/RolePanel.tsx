import { CopyPlus, Globe, Shield, ShieldOff, SquareTerminal, UserCog } from 'lucide-solid'
import { createResource, createSignal, For, onMount, Show, type JSX } from 'solid-js'
import { roleHex, type Project, type RoleEntry, type SandboxEntry } from '../../../shared'
import { errorText } from '../notices'
import { api } from '../api'
import { defaultSandbox, readDefaultSandbox } from '../default-sandboxes'
import { load as loadMokaConfig, saved } from '../moka-config'
import { paint } from './ui/paint'
import type { SandboxControl } from '../sandbox-control'
import { sandboxRun } from '../sandbox-runs'
import { SandboxControls } from './SandboxControls'

export interface RolePanelProps {
  /** Which list: the Roles panel's or the Sandboxes panel's. */
  part: 'roles' | 'sandboxes'
  project: Project
  /** Opens the roles (or sandboxes) form in a tab, on one of them; none: a new one. */
  onOpenRole: (focus?: { name: string; project?: string }) => void
  onOpenSandbox: (focus: { name: string; project?: string }) => void
  /** Copies a global one into the project (same name: it replaces the global one there). */
  onCopy: (part: 'roles' | 'sandboxes', entry: RoleEntry | SandboxEntry) => void
  /** Opens a terminal in sandbox `name`. */
  onTerminal: (name: string) => void
  /** The sandboxes as they run, and what can be done to them. */
  control: SandboxControl
  /** Opens a published port in the browser (a project on this machine). */
  onOpenPort?: (address: string) => void
}

/**
 * moka's roles, or its sandboxes, for the project on screen (a panel each;
 * their "new" buttons at the panel's title): the project's own first
 * (tagged), then the global ones; a global one the project has its own of
 * is dimmed. A row opens its form in a tab; a global one copies into the
 * project (same name: it replaces it there). Sandboxes: the project's one
 * picked over the list.
 */
export function RolePanel(props: RolePanelProps) {
  onMount(() => void loadMokaConfig())
  const [key] = createResource(
    () => props.project,
    (project) => api.mokaProject(project.path, project.host),
  )
  const mine = <T extends { scope?: string; project?: string }>(all: T[] | undefined) =>
    (all ?? []).filter((one) => one.scope === 'local' && !key.error && one.project === key())
  const globals = <T extends { scope?: string }>(all: T[] | undefined) => (all ?? []).filter((one) => one.scope !== 'local')
  const roles = () => (saved.roles ?? []).filter((role) => !role.name.startsWith('_'))
  /** A global one the project has its own of: replaced here. */
  const replaced = (name: string, own: { name: string }[]) => own.some((one) => one.name === name)
  const sandboxCount = () => mine(saved.sandboxes).length + globals(saved.sandboxes).length
  // The sandbox the project runs in: its new chats, its terminals, mokaccino's git.
  const chosen = () => defaultSandbox(props.project)
  const [saving, setSaving] = createSignal(false)
  const [choosing, setChoosing] = createSignal<string>()
  /** What can be the project's: its own, and the global ones it has none of. */
  const choices = () => [
    ...mine(saved.sandboxes).map((one) => one.name),
    ...globals(saved.sandboxes)
      .filter((one) => !replaced(one.name, mine(saved.sandboxes)))
      .map((one) => one.name),
  ]
  const choose = async (name: string) => {
    setChoosing(undefined)
    setSaving(true)
    try {
      await api.setProjectSandbox(props.project, name || null)
    } catch (error) {
      setChoosing(errorText(error))
    }
    await readDefaultSandbox(props.project)
    setSaving(false)
  }
  const roleCount = () => mine(roles()).length + globals(roles()).length

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Show when={props.part === 'sandboxes'}>
        <Show when={saved.sandboxes} fallback={<Hint>Reading…</Hint>}>
          <Show when={sandboxCount()} fallback={<Hint>No sandbox: tools run on the machine itself.</Hint>}>
            <Heading>Available</Heading>
            {/* The project's own first (tagged), then the global ones (dimmed where the project's replaces them). */}
            <For each={[...mine(saved.sandboxes), ...globals(saved.sandboxes)]}>
              {(sandbox) => {
                const own = sandbox.scope === 'local'
                const hidden = () => !own && replaced(sandbox.name, mine(saved.sandboxes))
                return (
                  <Row
                    icon={<Shield size={14} />}
                    tone="text-done"
                    name={sandbox.name}
                    note={sandboxNote(sandbox)}
                    network={sandbox.network}
                    tag={own ? 'project' : undefined}
                    dim={hidden()}
                    active={props.control.active(props.project, sandbox.name, sandbox.type)}
                    onClick={() => props.onOpenSandbox(own ? { name: sandbox.name, project: sandbox.project } : { name: sandbox.name })}
                    copy={!own && key() ? () => props.onCopy('sandboxes', sandbox) : undefined}
                    terminal={hidden() ? undefined : () => props.onTerminal(sandbox.name)}
                  />
                )
              }}
            </For>
            {/* This project's: the sandbox it runs in, and that sandbox as it runs. */}
            <div class="mt-2 flex flex-col gap-1.5 border-t border-line pt-2 pr-3 pl-4">
              <label class="flex items-center gap-3">
                <span class="flex shrink-0 items-center gap-1.5 text-small whitespace-nowrap text-muted">
                  {/* As the strip's icon: a green shield with one, slashed and red without. */}
                  <Show when={chosen()} fallback={<ShieldOff size={13} class="shrink-0 text-failed" aria-label="No sandbox" />}>
                    <Shield size={13} class="shrink-0 text-done" aria-label="A sandbox" />
                  </Show>
                  Runs in
                </span>
                <select
                  aria-label="The sandbox the project runs in"
                  class="field h-7 min-w-0 flex-1"
                  value={chosen() ?? ''}
                  disabled={chosen() === undefined || saving()}
                  onChange={(event) => void choose(event.currentTarget.value)}
                >
                  <option value="">No sandbox</option>
                  <For each={choices()}>{(name) => <option value={name}>{name}</option>}</For>
                  {/* One the project names but that is gone: shown as it is. */}
                  <Show when={chosen() && !choices().includes(chosen()!)}>
                    <option value={chosen()!}>{chosen()} (missing)</option>
                  </Show>
                </select>
              </label>
              <Show when={choosing()}>{(text) => <div class="text-small text-failed">{text()}</div>}</Show>
              <Show when={chosen()}>
                {(name) => (
                  <SandboxControls
                    project={props.project}
                    name={name()}
                    type={sandboxRun(props.project, name())?.type ?? saved.sandboxes?.find((one) => one.name === name())?.type}
                    control={props.control}
                    onOpenPort={props.onOpenPort}
                  />
                )}
              </Show>
            </div>
          </Show>
        </Show>
      </Show>
      <Show when={props.part === 'roles'}>
        <Show when={saved.roles} fallback={<Hint>Reading…</Hint>}>
          <Show when={roleCount()} fallback={<Hint>No role.</Hint>}>
            <For each={[...mine(roles()), ...globals(roles())]}>
              {(role) => {
                const own = role.scope === 'local'
                return (
                  <Row
                    icon={<UserCog size={14} />}
                    color={roleColor(role)}
                    name={role.name}
                    note={role.description}
                    tag={own ? 'project' : undefined}
                    dim={!own && replaced(role.name, mine(roles()))}
                    onClick={() => props.onOpenRole(own ? { name: role.name, project: role.project } : { name: role.name })}
                    copy={!own && key() ? () => props.onCopy('roles', role) : undefined}
                  />
                )
              }}
            </For>
          </Show>
        </Show>
      </Show>
    </div>
  )
}

/** A role's color as the chats show it (`roleHex`: one by default). */
const roleColor = (role: RoleEntry): string => roleHex(role.name, role.color)

/** A sandbox's type, unless its name says it already. */
const sandboxNote = (sandbox: SandboxEntry) => (sandbox.name === sandbox.type ? '' : sandbox.type)

/** A part of a panel's list, named. */
function Heading(props: { children: string }) {
  return <div class="pt-1 pr-3 pb-0.5 pl-4 text-meta font-medium tracking-wide text-muted uppercase">{props.children}</div>
}

function Hint(props: { children: string }) {
  return <div class="py-1 pr-3 pl-4 text-small text-muted">{props.children}</div>
}

/**
 * A row: icon and name (a role's in its color, a sandbox's icon `done`),
 * its note muted; "project" on a project's own; a global one has
 * "copy to this project" on hover; a sandbox, a terminal in it.
 */
function Row(props: {
  icon: JSX.Element
  /** A class for the icon (when no `color`). */
  tone?: string
  color?: string
  name: string
  note?: string
  network?: boolean
  tag?: string
  dim?: boolean
  /** A sandbox's: it runs (its container; bubblewrap, something uses it). */
  active?: boolean
  onClick: () => void
  copy?: () => void
  /** A sandbox's: opens a terminal in it. */
  terminal?: () => void
}) {
  return (
    <div class={`group/row flex h-7 items-center hover:bg-raised ${props.dim ? 'opacity-45' : ''}`}>
      <button
        type="button"
        class="flex h-full min-w-0 flex-1 items-center gap-2 pl-4 text-left"
        title={props.dim ? `${props.name}: replaced in this project by its own` : props.name}
        onClick={() => props.onClick()}
      >
        <span class={`flex shrink-0 ${props.color ? '' : (props.tone ?? 'text-muted')}`} ref={(element) => paint(element, 'color', () => props.color)}>
          {props.icon}
        </span>
        <span class="min-w-0 shrink-0 truncate text-text" ref={(element) => paint(element, 'color', () => props.color)}>
          {props.name}
        </span>
        <Show when={props.active}>
          <span class="size-1.5 shrink-0 rounded-full bg-done" title="Running" aria-label="running" />
        </Show>
        <Show when={props.network}>
          <span class="flex shrink-0 text-muted" title="Network on">
            <Globe size={12} />
          </span>
        </Show>
        <span class="min-w-0 flex-1 truncate text-small text-muted">{props.note}</span>
        <Show when={props.tag}>
          <span class="mr-2 shrink-0 rounded-ui border border-accent/40 px-1 text-meta leading-4 text-accent">{props.tag}</span>
        </Show>
      </button>
      <Show when={props.copy}>
        <button
          type="button"
          class="mr-2 hidden size-6 shrink-0 items-center justify-center rounded-ui text-muted group-hover/row:flex hover:bg-hover hover:text-text"
          title="Copy to this project (same name: replaces it here)"
          aria-label={`Copy ${props.name} to this project`}
          onClick={() => props.copy!()}
        >
          <CopyPlus size={14} />
        </button>
      </Show>
      <Show when={props.terminal}>
        <button
          type="button"
          class="mr-2 flex size-6 shrink-0 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
          title={`New terminal in ${props.name}`}
          aria-label={`New terminal in ${props.name}`}
          onClick={() => props.terminal!()}
        >
          <SquareTerminal size={14} />
        </button>
      </Show>
    </div>
  )
}
