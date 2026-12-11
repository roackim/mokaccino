import type { GitFile } from '../../shared'

/** git's letter, its color and what it means. */
export const GIT_MARKS: Record<GitFile['status'], { color: string; title: string }> = {
  M: { color: 'text-attention', title: 'Modified' },
  A: { color: 'text-done', title: 'Added' },
  '?': { color: 'text-done', title: 'Untracked' },
  D: { color: 'text-failed', title: 'Deleted' },
  R: { color: 'text-attention', title: 'Renamed' },
  U: { color: 'text-failed', title: 'Conflicted' },
}

/** git's letter as shown: untracked as U (new), a conflict as `!`. */
export const gitLetter = (status: GitFile['status']): string => (status === '?' ? 'U' : status === 'U' ? '!' : status)
