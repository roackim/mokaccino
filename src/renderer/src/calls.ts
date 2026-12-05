/**
 * Which call gets a sound, as a phone does it: calls arriving together (a
 * burst) make one sound, the most urgent; a ringing tone is cut only by a
 * more urgent call (the others stay silent; their notifications still
 * show). Never two tones at once, so loudness never adds up. Pure: the
 * clock, the timer and the playing are given (tested in plain Node).
 */
import type { Attention, Tone } from '../../core/events'

/** Waiting for the user first, then a failure, then a turn done. */
export const URGENCY: Record<Attention, number> = { approval: 3, question: 3, failed: 2, done: 1 }

/** How long a burst gathers before its sound plays, in ms. */
export const BURST = 150

export interface Player {
  /** Plays `tone` at `volume`, cutting any tone still ringing; returns how long it rings (ms). */
  play: (tone: Tone, volume: number) => number
  now: () => number
  later: (run: () => void, ms: number) => void
}

export class Calls {
  private gathered: { tone: Tone; volume: number; urgency: number } | undefined
  private ringing: { urgency: number; until: number } | undefined

  constructor(private readonly player: Player) {}

  /** A call for `why` that plays `tone`; it may end up silent (see above). */
  call(why: Attention, tone: Tone, volume: number): void {
    if (tone === 'none' || volume <= 0) return
    const urgency = URGENCY[why]
    // Among equals, the first of the burst.
    if (this.gathered && urgency <= this.gathered.urgency) return
    const first = !this.gathered
    this.gathered = { tone, volume, urgency }
    if (first) this.player.later(() => this.ring(), BURST)
  }

  /** Plays `tone` now (a preview), whatever rings. */
  preview(tone: Tone, volume: number): void {
    if (tone === 'none' || volume <= 0) return
    this.start(tone, volume, Infinity)
  }

  private ring(): void {
    const chosen = this.gathered!
    this.gathered = undefined
    const busy = this.ringing && this.player.now() < this.ringing.until
    if (busy && chosen.urgency <= this.ringing!.urgency) return
    this.start(chosen.tone, chosen.volume, chosen.urgency)
  }

  private start(tone: Tone, volume: number, urgency: number): void {
    const rings = this.player.play(tone, volume)
    // A preview is not a call: a call right after it may cut it.
    this.ringing = { urgency: urgency === Infinity ? 0 : urgency, until: this.player.now() + rings }
  }
}
