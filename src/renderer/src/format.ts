/** Numbers as the window writes them. */

/** Token counts: 950 → 950, 12345 → 12.3k, 200000 → 200k, 1048576 → 1M. */
export function short(tokens: number): string {
  if (tokens < 1000) return String(tokens)
  if (tokens < 1_000_000) return `${+(tokens / 1000).toFixed(tokens < 100_000 ? 1 : 0)}k`
  return `${+(tokens / 1_000_000).toFixed(1)}M`
}
