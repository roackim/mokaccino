import { Kept } from './git-cache'

/**
 * The parents of the commits the History panel has listed: a commit opened
 * from there is compared with its first parent at once, its own details
 * read meanwhile (in a sandbox each git call takes a moment).
 */
export const knownParents = new Kept<string[]>()
