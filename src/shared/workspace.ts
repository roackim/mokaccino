/** A project's files and repository, as the workspace reads and writes them; its terminals. */

import type { Project } from './session'

/**
 * A save refused: the file (or moka's config) is no longer what was read.
 * The same words in remote-start.py; the window knows the refusal by them.
 */
export const CHANGED_ON_DISK = 'changed on disk'

/** A terminal (src/core/terminals.ts): a login shell in a project's folder. */
export interface TerminalInfo {
  id: string
  project: Project
  /** The sandbox it runs in (`moka shell`); none: on the host. */
  sandbox?: string
  /** Its exit code once it ended (null: killed by a signal, or it never started). */
  exit?: number | null
}

/** One entry of a folder: a folder or anything else (a file, a link to one). */
export interface DirEntry {
  name: string
  dir: boolean
}

/**
 * A file operation from the file tree (FOUNDATIONAL_DECISIONS.md, "The
 * workspace", changed 2026-12-10). Paths are relative to the project and
 * never leave it; nothing is ever overwritten. Each answers the path it
 * made (`delete`: the path removed).
 */
export type FileChange =
  /** A new empty file, or folder. */
  | { op: 'create'; path: string; dir: boolean }
  /** Rename, or move to another folder: `to` is the new path whole. */
  | { op: 'move'; from: string; to: string }
  /** A copy into the folder `into` ('' the project), under a free name ("name copy"). */
  | { op: 'copy'; from: string; into: string }
  /** A new file from outside (a pasted screenshot, a file dropped): its bytes (base64), in `into` under a free name. */
  | { op: 'add'; into: string; name: string; data: string }
  /** To the trash with `trash` (this machine only), else for good. */
  | { op: 'delete'; path: string; trash?: boolean }
  /**
   * A file's new content (an editor's save), its bytes (base64), written in
   * place. `base`: the SHA-256 (hex) of the bytes it was edited from; when
   * the file no longer has them (the agent changed it), nothing is written
   * and it fails with "changed on disk". None: written whatever it holds.
   */
  | { op: 'save'; path: string; data: string; base?: string }

/** A file's size and, unless it is over the limit, its bytes (base64). */
export interface FileBytes {
  size: number
  data?: string
}

/** A changed file, as git status says: one letter for what changed. */
export interface GitFile {
  path: string
  /** M modified, A added, D deleted, R renamed, ? untracked, U conflicted. */
  status: 'M' | 'A' | 'D' | 'R' | '?' | 'U'
  /** A rename's old path. */
  from?: string
}

/** The repository's state; null when the project is not in one. */
export interface GitState {
  /** The branch, or null when detached. */
  branch: string | null
  /** Commits ahead of and behind its upstream (0 without one). */
  ahead: number
  behind: number
  files: GitFile[]
  /** What `.gitignore` leaves out: files, and folders ending with `/`. */
  ignored: string[]
}
