/** Small, dependency-free fuzzy matching for model and other picker lists. */

const CHAR = 8
const CONSECUTIVE = 36
const BOUNDARY = 40
const START = 30
const PREFIX = 400
const EXACT = 1_000
const SEPARATORS = new Set(['/', '-', '_', '.', ':', ' '])

/**
 * Scores case-insensitive subsequence matches, or returns null when a
 * space-separated query token does not match. Better matches score higher.
 */
export function fuzzyScore(text: string, query: string): number | null {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return 0
  const candidate = text.toLowerCase()
  let score = 0
  for (const token of tokens) {
    const part = scoreToken(candidate, token)
    if (part === null) return null
    score += part
  }
  if (tokens.length > 1) {
    const phrase = tokens.join(' ')
    if (candidate === phrase) score += EXACT
    else if (candidate.startsWith(phrase)) score += PREFIX
  }
  // Length only breaks otherwise close calls; it never outweighs a match bonus.
  return score - candidate.length * 0.01
}

/** Filters and ranks items, stably, with an optional cap on the result count. */
export function fuzzyFilter<T>(items: readonly T[], query: string, key: (item: T) => string, limit?: number): T[] {
  const cap = limit === undefined ? items.length : Math.max(0, Math.floor(limit))
  if (!query.trim()) return items.slice(0, cap)
  return items
    .map((item, index) => {
      const text = key(item)
      return { item, index, text, score: fuzzyScore(text, query) }
    })
    .filter((entry) => entry.score !== null)
    .sort((a, b) => b.score! - a.score! || a.text.length - b.text.length || a.index - b.index)
    .slice(0, cap)
    .map((entry) => entry.item)
}

/** The best alignment of one token, using two rows rather than a text-sized matrix. */
function scoreToken(text: string, token: string): number | null {
  let best = new Array<number>(token.length + 1).fill(NEGATIVE)
  let ending = new Array<number>(token.length + 1).fill(NEGATIVE)
  let nextBest = new Array<number>(token.length + 1).fill(NEGATIVE)
  let nextEnding = new Array<number>(token.length + 1).fill(NEGATIVE)
  best[0] = 0

  for (let at = 0; at < text.length; at++) {
    nextBest.fill(NEGATIVE)
    nextEnding.fill(NEGATIVE)
    nextBest[0] = 0
    for (let matched = 1; matched <= token.length; matched++) {
      nextBest[matched] = best[matched]!
      if (text[at] !== token[matched - 1]) continue
      const boundary = at === 0 ? START : SEPARATORS.has(text[at - 1]!) ? BOUNDARY : 0
      const previous = best[matched - 1]!
      const run = ending[matched - 1]!
      const separate = previous === NEGATIVE ? NEGATIVE : previous + CHAR + boundary
      const consecutive = run === NEGATIVE ? NEGATIVE : run + CHAR + CONSECUTIVE + boundary
      nextEnding[matched] = Math.max(separate, consecutive)
      nextBest[matched] = Math.max(nextBest[matched]!, nextEnding[matched]!)
    }
    const previousBest = best
    best = nextBest
    nextBest = previousBest
    const previousEnding = ending
    ending = nextEnding
    nextEnding = previousEnding
  }

  const score = best[token.length]!
  if (score === NEGATIVE) return null
  if (text === token) return score + EXACT
  if (text.startsWith(token)) return score + PREFIX
  return score
}

const NEGATIVE = -1_000_000_000
