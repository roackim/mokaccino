/**
 * git's answers as the views last showed them (FOUNDATIONAL_DECISIONS.md,
 * 2026-12-16): a panel or a tab that comes back shows them at once, and
 * reads again behind them; an answer about commits by their hash never
 * changes, and is not read again. In memory for the window's life, the
 * last ones of each kind.
 */
import { createResource } from 'solid-js'
import type { ChangedFile, Commit, CommitInfo, GitState } from '../../shared'

/** How many answers of a kind are kept: the least recently used go first. */
const KEPT = 300

/** Answers by key, the least recently used dropped past `KEPT`. */
export class Kept<T> {
  private readonly answers = new Map<string, T>()

  has(key: string): boolean {
    return this.answers.has(key)
  }

  get(key: string): T | undefined {
    if (!this.answers.has(key)) return undefined
    const value = this.answers.get(key) as T
    // Used: the last to go.
    this.answers.delete(key)
    this.answers.set(key, value)
    return value
  }

  set(key: string, value: T): void {
    this.answers.delete(key)
    this.answers.set(key, value)
    if (this.answers.size > KEPT) this.answers.delete(this.answers.keys().next().value!)
  }
}

/** A project's status (branch, changed and ignored files): the Files panel's, History's count. */
export const statuses = new Kept<GitState | null>()
/** A project's history as History last showed it (all branches or one), every page read. */
export const histories = new Kept<{ commits: Commit[]; more: boolean; none: boolean }>()
/** A commit's whole message, by hash. */
export const commits = new Kept<CommitInfo | null>()
/** The files changed between two states. */
export const comparisons = new Kept<ChangedFile[] | null>()
/** One file's diff between two states. */
export const diffs = new Kept<string>()

/** What a view asks: the answer's key, how to read it, and whether it never changes (commits by hash). */
export interface Ask<T> {
  key: string
  read: () => Promise<T>
  fixed?: boolean
  /** Read again when this changes (a turn ended, ↻), the key the same. */
  again?: unknown
}

/** A side of a comparison that never changes: a commit by its whole hash (null: before the first commit). */
export const fixedRev = (rev: string | null): boolean => rev === null || /^[0-9a-f]{40}$|^[0-9a-f]{64}$/.test(rev)

export interface KeptRead<T> {
  /** The answer to what is asked now: the one read, else the one kept; undefined: none yet. */
  (): T | undefined
  /** It is being read (again). */
  reading: () => boolean
  /** The last read failed. */
  error: () => unknown
  /** Reads it again. */
  refetch: () => void
}

/**
 * Reads what `ask` names (false: nothing) as a resource that, meanwhile,
 * shows the answer kept under its key, and keeps the new one. A `fixed`
 * answer kept is not read again.
 */
export function keptRead<T>(kept: Kept<T>, ask: () => Ask<T> | false | undefined): KeptRead<T> {
  const [answer, { refetch }] = createResource(ask, async ({ key, read, fixed }) => {
    if (fixed && kept.has(key)) return { key, value: kept.get(key) as T }
    const value = await read()
    kept.set(key, value)
    return { key, value }
  })
  const shown = (): T | undefined => {
    const now = ask()
    if (!now) return undefined
    let read: { key: string; value: T } | undefined
    try {
      // `latest` throws the last error: the kept answer shows then.
      read = answer.latest
    } catch {
      read = undefined
    }
    return read?.key === now.key ? read.value : kept.get(now.key)
  }
  // eslint-disable-next-line solid/reactivity -- the accessor is handed on, read where it is used
  return Object.assign(shown, {
    reading: () => answer.loading,
    error: () => answer.error as unknown,
    refetch: () => void refetch(),
  })
}
