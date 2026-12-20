/** Time as it passes: seconds since a moment, ticking; a duration in words. */
import { createEffect, createSignal, onCleanup } from 'solid-js'

const [tick, setTick] = createSignal(Date.now())
let subscribers = 0
let timer: ReturnType<typeof setInterval> | undefined

function subscribe(): () => void {
  if (++subscribers === 1) {
    setTick(Date.now())
    timer = setInterval(() => setTick(Date.now()), 1000)
  }
  let active = true
  return () => {
    if (!active) return
    active = false
    if (--subscribers === 0 && timer !== undefined) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

/** Seconds since `from()` (0 while none), ticking each second while the owner lives. */
export function useSeconds(from: () => number | undefined): () => number {
  createEffect(() => {
    if (from() === undefined) return
    const unsubscribe = subscribe()
    onCleanup(unsubscribe)
  })
  return () => {
    const start = from()
    if (start === undefined) return 0
    return Math.max(0, Math.round((tick() - start) / 1000))
  }
}

/** `42s`, `2m 14s`, `1h 03m`. */
export function durationText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`
}
