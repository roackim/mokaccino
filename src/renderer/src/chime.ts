/**
 * The sound of a notification, synthesized (no file): rising when a turn is
 * done, a double tap when the agent waits for you, falling when it failed.
 */
import type { Attention } from '../../core/events'

/** Notes as [frequency in Hz, start in s]. */
const TUNES: Record<Attention, [number, number][]> = {
  done: [
    [659.25, 0],
    [987.77, 0.11],
  ],
  approval: [
    [880, 0],
    [880, 0.14],
  ],
  question: [
    [880, 0],
    [880, 0.14],
  ],
  failed: [
    [440, 0],
    [329.63, 0.13],
  ],
}

const VOLUME = 0.12
const LENGTH = 0.35

let context: AudioContext | undefined

export function chime(why: Attention): void {
  context ??= new AudioContext()
  const now = context.currentTime
  for (const [frequency, start] of TUNES[why]) {
    const tone = context.createOscillator()
    const gain = context.createGain()
    tone.type = 'sine'
    tone.frequency.value = frequency
    // A soft attack, then a bell-like fade.
    gain.gain.setValueAtTime(0, now + start)
    gain.gain.linearRampToValueAtTime(VOLUME, now + start + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + start + LENGTH)
    tone.connect(gain).connect(context.destination)
    tone.start(now + start)
    tone.stop(now + start + LENGTH)
  }
}
