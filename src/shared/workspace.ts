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

/** A branch or tag pointing at a commit, as the history labels it. */
export interface CommitRef {
  /** Short: `main`, `origin/main`, `v1.0`. */
  name: string
  kind: 'branch' | 'remote' | 'tag'
}

/** A commit of the history. */
export interface Commit {
  hash: string
  /** The first one first (a merge's: the branch merged into). */
  parents: string[]
  refs: CommitRef[]
  /** HEAD is here. */
  head: boolean
  author: string
  /** Unix seconds. */
  time: number
  subject: string
}

/** A page of the history, newest first (topological), and whether more follow. */
export interface CommitPage {
  commits: Commit[]
  more: boolean
}

/** A commit with its whole message. */
export interface CommitInfo extends Commit {
  /** The message after the subject ("" when there is none). */
  body: string
}

/** One side of a comparison: a commit's hash, HEAD, or the files on disk. */
export const WORKTREE = 'worktree'

/** A file changed between two states. */
export interface ChangedFile {
  path: string
  /** A rename's (or copy's) old path. */
  from?: string
  /** A added, D deleted, M modified, R renamed, C copied, T type changed. */
  status: 'A' | 'D' | 'M' | 'R' | 'C' | 'T'
  /** Lines added and removed (0 for a binary file, or a new file git does not know). */
  added: number
  removed: number
  binary?: boolean
  /** Not known to git (a new file on disk): its diff is the file, whole. */
  untracked?: boolean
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

/** A sandbox's container in a project (podman, docker; `moka sandbox status`). */
export interface SandboxContainer {
  name: string
  running: boolean
  /** Made from the sandbox as it is now; false: outdated (its file changed, its image was rebuilt). */
  current: boolean
  /** ISO date. */
  started: string
  /** As `127.0.0.1:8100->8100/tcp`. */
  ports: string[]
}

/** A project's sandbox and its containers (none for bubblewrap: a process each). */
export interface SandboxRun {
  name: string
  type: string
  containers: SandboxContainer[]
}

export type SandboxAction = 'start' | 'stop' | 'restart'
