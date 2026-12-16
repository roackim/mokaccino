import { FolderTree, GitGraph, MessagesSquare, Settings as Gear, Shield, ShieldOff, SquareTerminal, UserCog } from 'lucide-solid'
import { For, Show, createEffect, type Component, type JSX } from 'solid-js'
import { Dynamic } from 'solid-js/web'

/** The panels the strip of icons opens, at the window's edge opposite the sidebar. */
export type PanelKind = 'sessions' | 'files' | 'history' | 'roles' | 'sandboxes'

export const PANELS: { kind: PanelKind; title: string; icon: Component<{ size?: number }>; empty: string }[] = [
  { kind: 'sessions', title: 'Sessions', icon: MessagesSquare, empty: "The project's sessions." },
  { kind: 'files', title: 'Files', icon: FolderTree, empty: "The project's files and the repository's state." },
  { kind: 'history', title: 'History', icon: GitGraph, empty: "The repository's commits." },
  { kind: 'roles', title: 'Roles', icon: UserCog, empty: "moka's roles, the project's and the global ones." },
  { kind: 'sandboxes', title: 'Sandboxes', icon: Shield, empty: "moka's sandboxes, the project's and the global ones." },
]

export interface RightBarProps {
  /** A project is on screen: its panels can open (else the strip holds only the settings). */
  project: boolean
  /** The project shown has a default sandbox (undefined: not read yet, or none shown): the Sandboxes icon says so. */
  sandboxed?: boolean
  /** The project's sandbox, as its shield shows it (green, filled, only while it runs): its classes and words. */
  sandboxShield?: { look: string; says: string }
  /** The Sandboxes icon's right-click: everything that can be done to the project's sandbox, at the pointer. */
  onSandboxMenu?: (x: number, y: number) => void
  /** The panel shown, or none. */
  open: PanelKind | null
  /** Shows a panel, or hides it (null). */
  onOpen: (kind: PanelKind | null) => void
  /** The window's side it is on (opposite the sidebar): its borders and edge on the inner side. */
  side: 'left' | 'right'
  /** The panel's width. */
  width: number
  /** The panel's scale (its text and rows), against the rest. */
  scale: number
  onResize: (event: PointerEvent) => void
  onResetWidth: () => void
  /** Opens the settings (the gear at the strip's foot). */
  onSettings: () => void
  /** Opens a new terminal in the project (a tab, not a panel). */
  onTerminal: () => void
  /** The terminal icon's right-click: a menu (a terminal in a sandbox), at the pointer. */
  onTerminalMenu: (x: number, y: number) => void
  /** Its terminal button, for a menu opened beside it from the keyboard. */
  terminalRef?: (button: HTMLButtonElement) => void
  /** What a panel holds; nothing yet: what it will hold, in one line. */
  content: (kind: PanelKind) => JSX.Element | undefined
  /** The project the panels are about, named after the panel's title. */
  projectName?: string
  /** A panel's buttons, at its title's right. */
  actions?: (kind: PanelKind) => JSX.Element | undefined
}

/**
 * The strip of icons at the window's edge, and the panel its icons open
 * (Ctrl+B shows or hides it); the settings' gear at its foot, on every page.
 */
export function RightBar(props: RightBarProps) {
  const shown = () => (props.project ? PANELS.find((panel) => panel.kind === props.open) : undefined)
  /** The border toward the chat. */
  const inner = () => (props.side === 'left' ? 'divide-r' : 'divide-l')
  return (
    <>
      <Show when={shown()}>
        {(panel) => (
          <aside
            class={`scaled relative flex shrink-0 flex-col bg-side text-ui ${inner()}`}
            aria-label={panel().title}
            ref={(element) =>
              createEffect(() => {
                element.style.setProperty('width', `${props.width}px`)
                element.style.setProperty('--scale', String(props.scale))
              })
            }
          >
            {/* The same edge as the sidebar's, toward the chat. */}
            <div
              class={`group/edge absolute top-0 bottom-0 z-10 w-2 cursor-col-resize ${props.side === 'left' ? '-right-[3.5px]' : '-left-[3.5px]'}`}
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize the panel"
              onPointerDown={(event) => props.onResize(event)}
              onDblClick={() => props.onResetWidth()}
            >
              <div class="mx-auto h-full w-0.5 transition-colors duration-150 group-hover/edge:bg-accent group-hover/edge:delay-200 group-active/edge:bg-accent group-active/edge:delay-0" />
            </div>
            <div class="flex h-10 shrink-0 items-center gap-1 pr-2 pl-4 text-small font-medium tracking-wide text-muted uppercase">
              <span class="min-w-0 flex-1 truncate">
                {panel().title}
                <Show when={props.projectName}>
                  <span class="font-normal tracking-normal normal-case"> · {props.projectName}</span>
                </Show>
              </span>
              {props.actions?.(panel().kind)}
            </div>
            {props.content(panel().kind) ?? <div class="px-4 text-label text-muted">{panel().empty}</div>}
          </aside>
        )}
      </Show>
      <nav class={`flex w-10 shrink-0 flex-col items-center gap-1 bg-side py-1.5 ${inner()}`} aria-label="Panels">
        <For each={props.project ? PANELS : []}>
          {(panel) => (
            <button
              type="button"
              class={`flex h-8 w-8 items-center justify-center rounded-ui hover:bg-hover ${
                props.open === panel.kind ? 'bg-hover text-bright' : 'text-muted hover:text-text'
              }`}
              title={`${panel.title} (Ctrl+B)`}
              aria-label={panel.title}
              aria-pressed={props.open === panel.kind}
              onClick={() => props.onOpen(props.open === panel.kind ? null : panel.kind)}
              onContextMenu={(event) => {
                if (panel.kind !== 'sandboxes' || !props.sandboxed || !props.onSandboxMenu) return
                event.preventDefault()
                props.onSandboxMenu(event.clientX, event.clientY)
              }}
            >
              {/* Sandboxes: the project's sandbox's shield (green, filled, only while it runs), red and slashed without (unknown yet: as is). */}
              <Show
                when={panel.kind === 'sandboxes' && props.sandboxed !== undefined}
                fallback={<panel.icon size={16} />}
              >
                <span title={props.sandboxShield ? `Sandboxes (${props.sandboxShield.says})` : undefined}>
                  <Dynamic
                    component={props.sandboxed ? Shield : ShieldOff}
                    size={16}
                    class={props.sandboxed ? (props.sandboxShield?.look ?? 'text-muted') : 'text-failed'}
                  />
                </span>
              </Show>
            </button>
          )}
        </For>
        {/* A new terminal: opens a tab, not a panel. */}
        <Show when={props.project}>
          <button
            ref={(button) => props.terminalRef?.(button)}
            type="button"
            class="flex h-8 w-8 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
            title="New terminal (Ctrl+`)"
            aria-label="New terminal"
            onClick={() => props.onTerminal()}
            onContextMenu={(event) => {
              event.preventDefault()
              props.onTerminalMenu(event.clientX, event.clientY)
            }}
          >
            <SquareTerminal size={16} />
          </button>
        </Show>
        {/* The settings at the foot, as VS Code's gear. */}
        <button
          type="button"
          class="mt-auto flex h-8 w-8 items-center justify-center rounded-ui text-muted hover:bg-hover hover:text-text"
          title="Settings (Ctrl+,)"
          aria-label="Settings"
          onClick={() => props.onSettings()}
        >
          <Gear size={16} />
        </button>
      </nav>
    </>
  )
}

/** A button at a panel's title's right (a new role, a new sandbox). */
export function PanelButton(props: { label: string; onClick: (event: MouseEvent) => void; children: JSX.Element }) {
  return (
    <button
      type="button"
      class="flex size-6 shrink-0 items-center justify-center rounded-ui text-muted normal-case hover:bg-hover hover:text-text"
      title={props.label}
      aria-label={props.label}
      onClick={(event) => props.onClick(event)}
    >
      {props.children}
    </button>
  )
}
