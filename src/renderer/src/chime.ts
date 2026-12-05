/**
 * The tones a call plays, synthesized (no file): short sine notes with a
 * soft attack and a bell-like fade. Each call reason has its own (settings);
 * which call sounds is `calls.ts`'s choice. One tone rings at a time.
 */
import type { Attention, Tone } from '../../core/events'
import { Calls } from './calls'

/** Notes as [frequency in Hz, start in s, length in s]. */
const TUNES: Record<Tone, [number, number, number][]> = {
  rise: [
    [659.25, 0, 0.35],
    [987.77, 0.11, 0.35],
  ],
  tap: [
    [880, 0, 0.3],
    [880, 0.14, 0.3],
  ],
  fall: [
    [440, 0, 0.35],
    [329.63, 0.13, 0.4],
  ],
  bell: [[1046.5, 0, 0.9]],
  arpeggio: [
    [523.25, 0, 0.3],
    [659.25, 0.08, 0.3],
    [783.99, 0.16, 0.45],
  ],
  soft: [[392, 0, 0.5]],
  none: [],
}

/** What the settings list shows for each tone. */
export const TONE_NAMES: Record<Tone, string> = {
  rise: 'Rising',
  tap: 'Double tap',
  fall: 'Falling',
  bell: 'Bell',
  arpeggio: 'Arpeggio',
  soft: 'Soft',
  none: 'None',
}

/** The loudest a tone gets (volume 100); 50, the default, is 0.12. */
const LOUDEST = 0.24

let context: AudioContext | undefined
/** The tone ringing now, through one gain: cut with a fade of a few ms (no click). */
let ringing: { gain: GainNode; notes: OscillatorNode[] } | undefined

/** Plays `tone` at `volume` (0–100), cutting the one ringing; returns how long it rings, in ms. */
function play(tone: Tone, volume: number): number {
  const notes = TUNES[tone]
  context ??= new AudioContext()
  const now = context.currentTime
  if (ringing) {
    ringing.gain.gain.cancelScheduledValues(now)
    ringing.gain.gain.setTargetAtTime(0, now, 0.005)
    for (const note of ringing.notes) note.stop(now + 0.04)
  }
  const master = context.createGain()
  master.gain.value = (LOUDEST * Math.min(100, Math.max(0, volume))) / 100
  master.connect(context.destination)
  const started: OscillatorNode[] = []
  for (const [frequency, start, length] of notes) {
    const note = context.createOscillator()
    const envelope = context.createGain()
    note.type = 'sine'
    note.frequency.value = frequency
    envelope.gain.setValueAtTime(0, now + start)
    envelope.gain.linearRampToValueAtTime(1, now + start + 0.01)
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + start + length)
    note.connect(envelope).connect(master)
    note.start(now + start)
    note.stop(now + start + length)
    started.push(note)
  }
  ringing = { gain: master, notes: started }
  return Math.max(0, ...notes.map(([, start, length]) => start + length)) * 1000
}

const calls = new Calls({ play, now: () => performance.now(), later: (run, ms) => setTimeout(run, ms) })

/** A call for `why`: its tone plays unless a burst or a ringing tone outranks it (`calls.ts`). */
export function chime(why: Attention, tone: Tone, volume = 50): void {
  calls.call(why, tone, volume)
}

/** Plays `tone` now (the settings' play buttons). */
export function preview(tone: Tone, volume = 50): void {
  calls.preview(tone, volume)
}
