/**
 * What the sandboxes' views take from the app: the panel and its popover,
 * the menus, the Settings page and the bar over a sandbox's files all act
 * through it, so each does a thing the same way.
 */
import type { Project, SessionInfo } from '../../shared'
import type { SandboxControl } from './sandbox-control'
import type { Transcript } from './transcript'

export interface SandboxApp {
  control: SandboxControl
  /** A session's transcript, for finding an agent's build. */
  transcriptOf: (id: string) => Transcript
  /** Every session, newest first. */
  ordered: () => SessionInfo[]
  /** The project on screen, if any. */
  project: () => Project | undefined
  /** A file of mokaccino's moka config (`sandboxes/gpu.Containerfile`), as a tab. */
  openFile: (path: string, keep?: boolean) => void
  /** Builds a sandbox's image on its project's host, out of sight. */
  build: (project: Project, id: string) => void
  /** A build's terminal, as a tab in its project. */
  showBuild: (project: Project, id: string) => void
  /** A chat's bash call (the agent's build) in a tab. */
  openOutput: (session: string, call: string) => void
  /** Sandbox `id`'s agent in its project, as a chat in a tab, `text` in its input. */
  ask: (project: Project, id: string, text: string) => void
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
