import { CopyPlus, Plus, Shield, UserCog } from 'lucide-solid'
import { createResource, For, onMount, Show, type JSX } from 'solid-js'
import type { Project, RoleEntry, SandboxEntry } from '../../../core/events'
import { loadMokaConfig, saved } from './MokaSettings'

export interface RolePanelProps {
  project: Project
  /** Opens the roles (or sandboxes) form in a tab, on one of them; none: a new one. */
  onOpenRole: (focus?: { name: string; project?: string }) => void
  onOpenSandbox: (focus?: { name: string; project?: string }) => void
  /** Copies a global one into the project (same name: it replaces the global one there). */
  onCopy: (part: 'roles' | 'sandboxes', entry: RoleEntry | SandboxEntry) => void
  /** A sandbox made with the agent (a setup session). */
  onNewSandbox?: () => void
}

/**
 * moka's sandboxes and roles: the project's own, then the global ones. A
 * row opens its form in a tab; a global one can be copied into the project
 * (moka takes the project's over a global one of the same name).
 */
export function RolePanel(props: RolePanelProps) {
  onMount(() => void loadMokaConfig())
  const [key] = createResource(
    () => props.project,
    (project) => window.mokaccino.mokaProject(project.path, project.host),
  )
  const mine = <T extends { scope?: string; project?: string }>(all: T[] | undefined) =>
    (all ?? []).filter((one) => one.scope === 'local' && one.project === key())
  const globals = <T extends { scope?: string }>(all: T[] | undefined) => (all ?? []).filter((one) => one.scope !== 'local')
  const roles = () => (saved.roles ?? []).filter((role) => !role.name.startsWith('_'))
  /** A global one the project has its own of: replaced here. */
  const replaced = (name: string, own: { name: string }[]) => own.some((one) => one.name === name)

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Section
        title="Sandboxes"
        add={
          <>
            <Show when={props.onNewSandbox}>
              <AddButton label="New sandbox with the agent" onClick={() => props.onNewSandbox!()} text="Agent" />
            </Show>
            <AddButton label="New sandbox (form)" onClick={() => props.onOpenSandbox()} />
          </>
        }
      >
        <Sub title="This project" />
        <Show when={mine(saved.sandboxes).length} fallback={<Hint>None of its own.</Hint>}>
          <For each={mine(saved.sandboxes)}>
            {(sandbox) => (
              <Row
                icon={<Shield size={14} class="text-done" />}
                name={sandbox.name}
                note={sandboxNote(sandbox)}
                onClick={() => props.onOpenSandbox({ name: sandbox.name, project: sandbox.project })}
              />
            )}
          </For>
        </Show>
        <Sub title="Global" />
        <Show when={globals(saved.sandboxes).length} fallback={<Hint>{saved.sandboxes ? 'None.' : 'Reading…'}</Hint>}>
          <For each={globals(saved.sandboxes)}>
            {(sandbox) => (
              <Row
                icon={<Shield size={14} class="text-done" />}
                name={sandbox.name}
                note={replaced(sandbox.name, mine(saved.sandboxes)) ? 'replaced here' : sandboxNote(sandbox)}
                dim={replaced(sandbox.name, mine(saved.sandboxes))}
                onClick={() => props.onOpenSandbox({ name: sandbox.name })}
                copy={key() ? () => props.onCopy('sandboxes', sandbox) : undefined}
              />
            )}
          </For>
        </Show>
      </Section>
      <Section title="Roles" add={<AddButton label="New role" onClick={() => props.onOpenRole()} />}>
        <Sub title="This project" />
        <Show when={mine(roles()).length} fallback={<Hint>None of its own.</Hint>}>
          <For each={mine(roles())}>
            {(role) => (
              <Row
                icon={<UserCog size={14} class="text-muted" />}
                name={role.name}
                note={role.description}
                onClick={() => props.onOpenRole({ name: role.name, project: role.project })}
              />
            )}
          </For>
        </Show>
        <Sub title="Global" />
        <Show when={globals(roles()).length} fallback={<Hint>{saved.roles ? 'None.' : 'Reading…'}</Hint>}>
          <For each={globals(roles())}>
            {(role) => (
              <Row
                icon={<UserCog size={14} class="text-muted" />}
                name={role.name}
                note={replaced(role.name, mine(roles())) ? 'replaced here' : role.description}
                dim={replaced(role.name, mine(roles()))}
                onClick={() => props.onOpenRole({ name: role.name })}
                copy={key() ? () => props.onCopy('roles', role) : undefined}
              />
            )}
          </For>
        </Show>
      </Section>
    </div>
  )
}

const sandboxNote = (sandbox: SandboxEntry) => sandbox.type + (sandbox.network ? ', network' : '')

function Section(props: { title: string; add?: JSX.Element; children: JSX.Element }) {
  return (
    <section class="mb-3">
      <div class="flex h-8 items-center gap-1 pr-2 pl-4 text-small font-medium tracking-wide text-muted uppercase">
        <span class="flex-1">{props.title}</span>
        {props.add}
      </div>
      {props.children}
    </section>
  )
}

function Sub(props: { title: string }) {
  return <div class="px-4 pt-1 text-small text-muted">{props.title}</div>
}

function Hint(props: { children: string }) {
  return <div class="px-4 text-small leading-6 text-muted opacity-70">{props.children}</div>
}

function AddButton(props: { label: string; onClick: () => void; text?: string }) {
  return (
    <button
      type="button"
      class="flex h-6 items-center gap-1 rounded-ui px-1.5 tracking-normal normal-case hover:bg-hover hover:text-text"
      title={props.label}
      aria-label={props.label}
      onClick={() => props.onClick()}
    >
      <Plus size={13} />
      <Show when={props.text}>
        <span>{props.text}</span>
      </Show>
    </button>
  )
}

/** A row: opens its form; a global one has "copy to this project" on hover, at its end. */
function Row(props: { icon: JSX.Element; name: string; note?: string; dim?: boolean; onClick: () => void; copy?: () => void }) {
  return (
    <div class={`group/row flex h-6 items-center hover:bg-raised ${props.dim ? 'opacity-50' : ''}`}>
      <button type="button" class="flex h-full min-w-0 flex-1 items-center gap-2 pl-4 text-left text-text" title={props.name} onClick={() => props.onClick()}>
        <span class="flex shrink-0">{props.icon}</span>
        <span class="min-w-0 shrink-0 truncate">{props.name}</span>
        <Show when={props.note}>
          <span class="min-w-0 flex-1 truncate text-small text-muted">{props.note}</span>
        </Show>
      </button>
      <Show when={props.copy}>
        <button
          type="button"
          class="mr-2 hidden size-5 shrink-0 items-center justify-center rounded-ui text-muted group-hover/row:flex hover:bg-hover hover:text-text"
          title="Copy to this project (same name: replaces it here)"
          aria-label={`Copy ${props.name} to this project`}
          onClick={() => props.copy!()}
        >
          <CopyPlus size={13} />
        </button>
      </Show>
    </div>
  )
}
