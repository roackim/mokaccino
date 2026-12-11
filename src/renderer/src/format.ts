/** Numbers, and answers, as the window writes them. */
import type { Answer } from '../../shared'

/** Token counts: 950 → 950, 12345 → 12.3k, 200000 → 200k, 1048576 → 1M. */
export function short(tokens: number): string {
  if (tokens < 1000) return String(tokens)
  if (tokens < 1_000_000) return `${+(tokens / 1000).toFixed(tokens < 100_000 ? 1 : 0)}k`
  return `${+(tokens / 1_000_000).toFixed(1)}M`
}

/** "just now", "5 min ago", "3 h ago", "2 d ago", then the date. */
export function ago(iso: string, now = Date.now()): string {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / 1440)} d ago`
  return new Date(iso).toLocaleDateString()
}

/** An answer to a question as words: its choices, then what was typed; '' for none. */
export const answerWords = (answer: Answer | null | undefined): string =>
  [...(answer?.choices ?? []), answer?.text.trim() ?? ''].filter(Boolean).join(', ')
