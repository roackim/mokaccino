const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' })

/** Counts grapheme clusters containing something other than whitespace. */
function countNonWhitespace(text: string): number {
  let count = 0
  for (const { segment } of graphemes.segment(text)) {
    if (segment.trim()) count++
  }
  return count
}

/** The UTF-16 offset just after `count` non-whitespace clusters, including preceding whitespace. */
function advanceNonWhitespace(text: string, count: number): number {
  if (count <= 0) return 0
  let seen = 0
  for (const { segment, index } of graphemes.segment(text)) {
    if (!segment.trim()) continue
    seen++
    if (seen >= count) return index + segment.length
  }
  return text.length
}

/**
 * Smooths streamed text into grapheme-sized grains over a bounded window.
 * All time comes from the caller; the oldest buffered character anchors the deadline.
 */
export class StreamRevealer {
  private readonly stepInterval: number
  private buffer = ''
  private oldest: number | undefined
  private lastStep: number | undefined

  constructor(
    private readonly targetFps = 60,
    private readonly maxWindowMs = 250,
  ) {
    this.stepInterval = targetFps > 0 ? 1000 / targetFps : 0
  }

  /** Appends newly arrived text without moving the oldest buffered character's deadline. */
  ingest(text: string, nowMs: number): void {
    if (!text) return
    if (!this.buffer) this.oldest = nowMs
    this.buffer += text
  }

  /** Releases one grain, or everything when the oldest text reaches its deadline. */
  tick(nowMs: number): string {
    if (!this.buffer) {
      this.oldest = undefined
      return ''
    }
    // 0.5 ms tolerance avoids skipping every other frame under 60 Hz requestAnimationFrame jitter.
    if (this.lastStep !== undefined && nowMs < this.lastStep + this.stepInterval - 0.5) return ''

    const remaining = this.pending()
    this.lastStep = nowMs
    if (remaining === 0) return this.release(this.buffer.length)

    const deadline = (this.oldest ?? nowMs) + this.maxWindowMs
    if (nowMs >= deadline) return this.release(this.buffer.length)

    const stepsLeft = Math.max(1, Math.round(((deadline - nowMs) * this.targetFps) / 1000))
    const grain = Math.max(1, Math.ceil(remaining / stepsLeft))
    return this.release(advanceNonWhitespace(this.buffer, grain))
  }

  /** Releases all pending text immediately. */
  flush(): string {
    if (!this.buffer) return ''
    return this.release(this.buffer.length)
  }

  /** Clears pending text and all clock state. */
  reset(): void {
    this.buffer = ''
    this.oldest = undefined
    this.lastStep = undefined
  }

  active(): boolean {
    return this.buffer.length > 0
  }

  /** Number of non-whitespace grapheme clusters still waiting to be released. */
  pending(): number {
    return countNonWhitespace(this.buffer)
  }

  private release(offset: number): string {
    const released = this.buffer.slice(0, offset)
    this.buffer = this.buffer.slice(offset)
    if (!this.buffer) this.oldest = undefined
    return released
  }
}
