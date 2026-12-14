/** Time as it passes: seconds since a moment, ticking; a duration in words. */
import { createSignal, onCleanup } from 'solid-js'

/** Seconds since `from()` (0 while none), ticking each second while the owner lives. */
export function useSeconds(from: () => number | undefined): () => number {
  const [now, setNow] = createSignal(Date.now())
  const timer = setInterval(() => setNow(Date.now()), 1000)
  onCleanup(() => clearInterval(timer))
  return () => Math.max(0, Math.round((now() - (from() ?? now())) / 1000))
}

/** `42s`, `2m 14s`, `1h 03m`. */
export function durationText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
}
