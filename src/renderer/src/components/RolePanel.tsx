import { Plus, Shield, ShieldOff, UserCog } from 'lucide-solid'
import { For, onMount, Show, type JSX } from 'solid-js'
import type { NamedChoice, RoleEntry, SandboxEntry, SessionInfo } from '../../../core/events'
import { loadMokaConfig, saved } from './MokaSettings'

export interface RolePanelProps {
  /** The chat in focus, if it is of this project. */
  chat?: SessionInfo
  /** The sandboxes moka offers in this project (its own and the global ones), by name. */
  offered?: NamedChoice[]
  /** The roles moka offers (moka's default marked). */
  roles?: NamedChoice[]
  onOpenRole: (name?: string) => void
  onOpenSandbox: (name?: string) => void
  /** A sandbox made with the agent (a setup session), from the chat in focus. */
  onNewSandbox?: () => void
}

/**
 * The chat's role and sandbox, and moka's roles and sandboxes: the
 * project's own, then the global ones. A row opens its form in a tab.
 */
export function RolePanel(props: RolePanelProps) {
  onMount(() => void loadMokaConfig())
  const offered = () => new Set((props.offered ?? []).map((one) => one.name))
  const local = () => (saved.sandboxes ?? []).filter((one) => one.scope === 'local' && offered().has(one.name))
  const global = () => (saved.sandboxes ?? []).filter((one) => one.scope === 'global')
  const roles = () => (saved.roles ?? []).filter((role) => !role.name.startsWith('_'))
  const chatRole = () => props.chat?.settings.role ?? props.roles?.find((role) => role.default)?.name
  const chatSandbox = () => props.chat?.settings.sandbox

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Show when={props.chat}>
        <Section title="This chat">
          <Row
            icon={<UserCog size={14} class="text-muted" />}
            name={chatRole() ?? 'default role'}
            note="role"
            onClick={() => props.onOpenRole(chatRole())}
          />
          <Row
            icon={chatSandbox() ? <Shield size={14} class="text-done" /> : <ShieldOff size={14} class="text-doing" />}
            name={chatSandbox() ?? 'no sandbox'}
            note="sandbox"
            onClick={() => props.onOpenSandbox(chatSandbox() ?? undefined)}
          />
        </Section>
      </Show>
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
        <Show when={local().length} fallback={<Hint>None of its own.</Hint>}>
          <For each={local()}>{(sandbox) => <SandboxRow sandbox={sandbox} current={sandbox.name === chatSandbox()} onClick={() => props.onOpenSandbox(sandbox.name)} />}</For>
        </Show>
        <Sub title="Global" />
        <Show when={global().length} fallback={<Hint>{saved.sandboxes ? 'None.' : 'Reading…'}</Hint>}>
          <For each={global()}>{(sandbox) => <SandboxRow sandbox={sandbox} current={sandbox.name === chatSandbox()} onClick={() => props.onOpenSandbox(sandbox.name)} />}</For>
        </Show>
      </Section>
      <Section title="Roles" add={<AddButton label="New role" onClick={() => props.onOpenRole()} />}>
        <Sub title="Global" />
        <Show when={roles().length} fallback={<Hint>{saved.roles ? 'None.' : 'Reading…'}</Hint>}>
          <For each={roles()}>{(role) => <RoleRow role={role} current={role.name === chatRole()} onClick={() => props.onOpenRole(role.name)} />}</For>
        </Show>
      </Section>
    </div>
  )
}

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
      class="flex h-6 items-center gap-1 rounded-ui px-1.5 normal-case tracking-normal hover:bg-hover hover:text-text"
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

function Row(props: { icon: JSX.Element; name: string; note?: string; current?: boolean; color?: string; onClick: () => void }) {
  return (
    <button
      type="button"
      class={`flex h-6 w-full items-center gap-2 px-4 text-left hover:bg-raised ${props.current ? 'text-bright' : 'text-text'}`}
      title={props.name}
      onClick={() => props.onClick()}
    >
      <span class="flex shrink-0">{props.icon}</span>
      <span class={`min-w-0 truncate ${props.current ? 'font-medium' : ''}`}>{props.name}</span>
      <Show when={props.note}>
        <span class="min-w-0 flex-1 truncate text-small text-muted">{props.note}</span>
      </Show>
    </button>
  )
}

function SandboxRow(props: { sandbox: SandboxEntry; current: boolean; onClick: () => void }) {
  return (
    <Row
      icon={<Shield size={14} class="text-done" />}
      name={props.sandbox.name}
      note={props.sandbox.type + (props.sandbox.network ? ', network' : '')}
      current={props.current}
      onClick={props.onClick}
    />
  )
}

function RoleRow(props: { role: RoleEntry; current: boolean; onClick: () => void }) {
  return (
    <Row
      icon={<UserCog size={14} class="text-muted" />}
      name={props.role.name}
      note={props.role.description}
      current={props.current}
      onClick={props.onClick}
    />
  )
}
