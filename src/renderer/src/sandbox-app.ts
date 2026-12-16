/**
 * What the sandboxes' views take from the app: the panel and its popover,
 * the menus, the Settings page and the bar over a sandbox's files all act
 * through it, so each does a thing the same way.
 */
import type { Project, SessionInfo } from '../../shared'
import type { ChatApp } from './components/ChatPane'
import type { SandboxControl } from './sandbox-control'

export interface SandboxApp {
  control: SandboxControl
  /** The chats' own: an agent's pane is a chat's. */
  chat: ChatApp
  /** Every session, newest first. */
  ordered: () => SessionInfo[]
  /** The project on screen, if any. */
  project: () => Project | undefined
  /** Every machine of the projects, `local` first. */
  hosts: () => string[]
  /** A file of mokaccino's moka config (`sandboxes/gpu.Containerfile`), as a tab. */
  openFile: (path: string, keep?: boolean) => void
  /** A chat, shown in its tab. */
  openChat: (id: string) => void
  /** A new sandbox: an agent's chat about it. */
  newSandbox: () => void
  /** Builds a sandbox's image on `host` (the project on screen's), out of sight. */
  build: (id: string, host: string) => void
  /** A build's terminal, as a tab. */
  showBuild: (id: string, host: string) => void
  /** A chat's bash call (the agent's build) in a tab. */
  openOutput: (session: string, call: string) => void
  /** Sandbox `id`'s agent as a chat in a tab, `text` in its input. */
  ask: (id: string, text: string) => void
  /** A terminal in the project on screen, in `sandbox`. */
  terminal: (sandbox: string) => void
  /** Opens a published port in the browser (a project on this machine). */
  openPort?: (address: string) => void
  /** The project's sandbox: where its chats, terminals and git run (null: none). */
  runIn: (project: Project, name: string | null) => Promise<void>
  /** moka's config was saved: the lists asked again. */
  saved: () => void
  /** A sandbox removed: its file's tabs close. */
  gone: (id: string) => void
}
