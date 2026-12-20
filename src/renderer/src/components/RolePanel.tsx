import { CopyPlus, UserCog } from 'lucide-solid'
import { createResource, For, onMount, Show, type JSX } from 'solid-js'
import { roleHex, type Project, type RoleEntry } from '../../../shared'
import { api } from '../api'
import { load as loadMokaConfig, saved } from '../moka-config'
import { paint } from './ui/paint'
import { Loading } from './ui/Loading'

export interface RolePanelProps {
  project: Project
  /** Opens the roles form in a tab, on one of them; none: a new one. */
  onOpenRole: (focus?: { name: string; project?: string }) => void
  /** Copies a global one into the project (same name: it replaces the global one there). */
  onCopy: (entry: RoleEntry) => void
}

/**
 * moka's roles, for the project on screen (its "new" button at the panel's
 * title): the project's own first (tagged), then the global ones; a global
 * one the project has its own of is dimmed. A row opens its form in a tab;
 * a global one copies into the project (same name: it replaces it there).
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
  const roleCount = () => mine(roles()).length + globals(roles()).length

  return (
    <div class="min-h-0 flex-1 overflow-auto pb-4">
      <Show when={saved.roles} fallback={<Loading label="Reading the roles" class="h-48" />}>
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
                  copy={!own && !key.error && key() ? () => props.onCopy(role) : undefined}
                />
              )
            }}
          </For>
        </Show>
      </Show>
    </div>
  )
}

/** A role's color as the chats show it (`roleHex`: one by default). */
const roleColor = (role: RoleEntry): string => roleHex(role.name, role.color)

function Hint(props: { children: string }) {
  return <div class="py-1 pr-3 pl-4 text-small text-muted">{props.children}</div>
}

/**
 * A row: icon and name in its color, its note muted; "project" on a
 * project's own; a global one has "copy to this project" on hover.
 */
function Row(props: {
  icon: JSX.Element
  color?: string
  name: string
  note?: string
  tag?: string
  dim?: boolean
  onClick: () => void
  copy?: () => void
}) {
  return (
    <div class={`group/row flex h-7 items-center hover:bg-raised ${props.dim ? 'opacity-45' : ''}`}>
      <button
        type="button"
        class="flex h-full min-w-0 flex-1 items-center gap-2 pl-4 text-left"
        title={props.dim ? `${props.name}: replaced in this project by its own` : props.name}
        onClick={() => props.onClick()}
      >
        <span class="flex shrink-0 text-muted" ref={(element) => paint(element, 'color', () => props.color)}>
          {props.icon}
        </span>
        <span class="min-w-0 shrink-0 truncate text-text" ref={(element) => paint(element, 'color', () => props.color)}>
          {props.name}
        </span>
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
    </div>
  )
}
