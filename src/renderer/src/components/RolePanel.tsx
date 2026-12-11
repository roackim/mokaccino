import { Bot, ChevronDown, ChevronRight, CopyPlus, Globe, Plus, Shield, SquareTerminal, UserCog } from 'lucide-solid'
import { createResource, createSignal, For, onMount, Show, type JSX } from 'solid-js'
import type { Project, RoleEntry, SandboxEntry } from '../../../core/events'
import { loadMokaConfig, saved } from './MokaSettings'
import { errorText } from '../notices'
import { paint } from './SettingsRow'

export interface RolePanelProps {
  project: Project
  /** Opens the roles (or sandboxes) form in a tab, on one of them; none: a new one. */
  onOpenRole: (focus?: { name: string; project?: string }) => void
  onOpenSandbox: (focus?: { name: string; project?: string }) => void
  /** Copies a global one into the project (same name: it replaces the global one there). */
  onCopy: (part: 'roles' | 'sandboxes', entry: RoleEntry | SandboxEntry) => void
  /** A sandbox made with the agent (a setup session). */
  onNewSandbox?: () => void
  /** Opens a terminal in sandbox `name`. */
  onTerminal: (name: string) => void
}

/**
 * moka's sandboxes and roles for the project on screen, as VS Code's views:
 * a section each (folded or not, kept), its buttons on hover. One list a
 * section: the project's own first (tagged), then the global ones; a
 * global one the project has its own of is dimmed. A row opens its form in
 * a tab; a global one copies into the project (same name: it replaces it there).
 */
export function RolePanel(props: RolePanelProps) {
  onMount(() => void loadMokaConfig())
  const [key] = createResource(
    () => props.project,
    (project) => window.mokaccino.mokaProject(project.path, project.host),
  )
  const mine = <T extends { scope?: string; project?: string }>(all: T[] | undefined) =>
    (all ?? []).filter((one) => one.scope === 'local' && !key.error && one.project === key())
  const globals = <T extends { scope?: string }>(all: T[] | undefined) => (all ?? []).filter((one) => one.scope !== 'local')
  const roles = () => (saved.roles ?? []).filter((role) => !role.name.startsWith('_'))
  /** A global one the project has its own of: replaced here. */
  const replaced = (name: string, own: { name: string }[]) => own.some((one) => one.name === name)
  const sandboxCount = () => mine(saved.sandboxes).length + globals(saved.sandboxes).length
  // The project's sandbox: where its new chats start, and mokaccino's git runs.
  const [chosen, { refetch: rechoose }] = createResource(
    () => props.project,
    (project) => window.mokaccino.projectSandbox(project).catch(() => null),
  )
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
    try {
      await window.mokaccino.setProjectSandbox(props.project, name || null)
    } catch (error) {
      setChoosing(errorText(error))
    }
    await rechoose()
  }
  const roleCount = () => mine(roles()).length + globals(roles()).length

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Section
        id="sandboxes"
        title="Sandboxes"
        count={saved.sandboxes ? sandboxCount() : undefined}
        actions={
          <>
            <Show when={props.onNewSandbox}>
              <HeadButton label="New sandbox with the agent" onClick={() => props.onNewSandbox!()}>
                <Bot size={14} />
              </HeadButton>
            </Show>
            <HeadButton label="New sandbox" onClick={() => props.onOpenSandbox()}>
              <Plus size={14} />
            </HeadButton>
          </>
        }
      >
        <Show when={saved.sandboxes} fallback={<Hint>Reading…</Hint>}>
          <Show when={sandboxCount()}>
            <div class="flex items-center gap-2 py-1 pr-3 pl-7">
              <label for="project-sandbox" class="shrink-0 text-small text-muted">
                The project's
              </label>
              <select
                id="project-sandbox"
                aria-label="The project's sandbox"
                class="field h-7 min-w-0 flex-1"
                value={chosen() ?? ''}
                disabled={chosen.loading}
                onChange={(event) => void choose(event.currentTarget.value)}
              >
                <option value="">None: on the machine itself</option>
                <For each={choices()}>{(name) => <option value={name}>{name}</option>}</For>
                {/* One the project names but that is gone: shown as it is. */}
                <Show when={chosen() && !choices().includes(chosen()!)}>
                  <option value={chosen()!}>{chosen()} (missing)</option>
                </Show>
              </select>
            </div>
            <Hint>{choosing() ?? 'New chats start in it; the changes, diffs and quick open run git in it.'}</Hint>
          </Show>
          <Show when={sandboxCount()} fallback={<Hint>No sandbox: tools run on the machine itself.</Hint>}>
            <For each={mine(saved.sandboxes)}>
              {(sandbox) => (
                <Row
                  icon={<Shield size={14} />}
                  tone="text-done"
                  name={sandbox.name}
                  note={sandboxNote(sandbox)}
                  network={sandbox.network}
                  tag="project"
                  onClick={() => props.onOpenSandbox({ name: sandbox.name, project: sandbox.project })}
                  terminal={() => props.onTerminal(sandbox.name)}
                />
              )}
            </For>
            <For each={globals(saved.sandboxes)}>
              {(sandbox) => (
                <Row
                  icon={<Shield size={14} />}
                  tone="text-done"
                  name={sandbox.name}
                  note={sandboxNote(sandbox)}
                  network={sandbox.network}
                  dim={replaced(sandbox.name, mine(saved.sandboxes))}
                  onClick={() => props.onOpenSandbox({ name: sandbox.name })}
                  copy={key() ? () => props.onCopy('sandboxes', sandbox) : undefined}
                  terminal={replaced(sandbox.name, mine(saved.sandboxes)) ? undefined : () => props.onTerminal(sandbox.name)}
                />
              )}
            </For>
          </Show>
        </Show>
      </Section>
      <Section
        id="roles"
        title="Roles"
        count={saved.roles ? roleCount() : undefined}
        actions={
          <HeadButton label="New role" onClick={() => props.onOpenRole()}>
            <Plus size={14} />
          </HeadButton>
        }
      >
        <Show when={saved.roles} fallback={<Hint>Reading…</Hint>}>
          <Show when={roleCount()} fallback={<Hint>No role.</Hint>}>
            <For each={mine(roles())}>
              {(role) => (
                <Row
                  icon={<UserCog size={14} />}
                  color={roleColor(role)}
                  name={role.name}
                  note={role.description}
                  tag="project"
                  onClick={() => props.onOpenRole({ name: role.name, project: role.project })}
                />
              )}
            </For>
            <For each={globals(roles())}>
              {(role) => (
                <Row
                  icon={<UserCog size={14} />}
                  color={roleColor(role)}
                  name={role.name}
                  note={role.description}
                  dim={replaced(role.name, mine(roles()))}
                  onClick={() => props.onOpenRole({ name: role.name })}
                  copy={key() ? () => props.onCopy('roles', role) : undefined}
                />
              )}
            </For>
          </Show>
        </Show>
      </Section>
    </div>
  )
}

/** A role's color as the chats show it: `#rrggbb` only (moka's palette names are the terminal's). */
const roleColor = (role: RoleEntry): string | undefined =>
  /^#[0-9a-fA-F]{6}/.test(role.color) ? role.color.slice(0, 7) : undefined

/** A sandbox's type, unless its name says it already. */
const sandboxNote = (sandbox: SandboxEntry) => (sandbox.name === sandbox.type ? '' : sandbox.type)

/** Which sections are folded, kept. */
const FOLDED = 'rolePanelFolded'
const [folded, setFolded] = createSignal<string[]>(
  (() => {
    try {
      const value = JSON.parse(localStorage.getItem(FOLDED) ?? '[]') as unknown
      return Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []
    } catch {
      return []
    }
  })(),
)
const toggleFolded = (id: string) => {
  const now = folded().includes(id) ? folded().filter((one) => one !== id) : [...folded(), id]
  setFolded(now)
  localStorage.setItem(FOLDED, JSON.stringify(now))
}

function Section(props: { id: string; title: string; count?: number; actions?: JSX.Element; children: JSX.Element }) {
  const open = () => !folded().includes(props.id)
  return (
    <section class="group/section">
      <div class="flex h-7 items-center pr-2 hover:bg-raised">
        <button
          type="button"
          class="flex h-full min-w-0 flex-1 items-center gap-1 pl-2 text-small font-semibold tracking-wide text-muted uppercase"
          aria-expanded={open()}
          onClick={() => toggleFolded(props.id)}
        >
          {open() ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          <span>{props.title}</span>
          <Show when={props.count !== undefined}>
            <span class="ml-1 font-normal tracking-normal normal-case opacity-70">{props.count}</span>
          </Show>
        </button>
        <div class="hidden items-center gap-0.5 group-hover/section:flex group-focus-within/section:flex">{props.actions}</div>
      </div>
      <Show when={open()}>
        <div class="pt-0.5 pb-2">{props.children}</div>
      </Show>
    </section>
  )
}

function Hint(props: { children: string }) {
  return <div class="py-1 pr-3 pl-7 text-small text-muted">{props.children}</div>
}

function HeadButton(props: { label: string; onClick: () => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="flex size-6 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
      title={props.label}
      aria-label={props.label}
      onClick={() => props.onClick()}
    >
      {props.children}
    </button>
  )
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
  onClick: () => void
  copy?: () => void
  /** A sandbox's: opens a terminal in it. */
  terminal?: () => void
}) {
  return (
    <div class={`group/row flex h-7 items-center hover:bg-raised ${props.dim ? 'opacity-45' : ''}`}>
      <button
        type="button"
        class="flex h-full min-w-0 flex-1 items-center gap-2 pl-7 text-left"
        title={props.dim ? `${props.name}: replaced in this project by its own` : props.name}
        onClick={() => props.onClick()}
      >
        <span class={`flex shrink-0 ${props.color ? '' : (props.tone ?? 'text-muted')}`} ref={(element) => paint(element, 'color', () => props.color)}>
          {props.icon}
        </span>
        <span class="min-w-0 shrink-0 truncate text-text" ref={(element) => paint(element, 'color', () => props.color)}>
          {props.name}
        </span>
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
