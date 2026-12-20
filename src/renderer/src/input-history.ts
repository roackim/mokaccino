/** Terminal-style navigation through a session's sent messages, oldest first. */
export class InputHistory {
  private readonly entries: string[]
  private index: number | null = null
  private draft = ''

  constructor(entries: readonly string[]) {
    this.entries = []
    for (const entry of entries) {
      if (!entry.trim() || this.entries[this.entries.length - 1] === entry) continue
      this.entries.push(entry)
    }
  }

  get browsing(): boolean {
    return this.index !== null
  }

  /** The next older entry, stashing the draft on the first step; undefined at no history. */
  older(currentDraft: string): string | undefined {
    if (!this.entries.length) return undefined
    if (this.index === null) {
      this.draft = currentDraft
      this.index = this.entries.length - 1
    } else if (this.index > 0) {
      this.index--
    }
    return this.entries[this.index]
  }

  /** The next newer entry, or the stashed draft after the newest; undefined when idle. */
  newer(): string | undefined {
    if (this.index === null) return undefined
    if (this.index < this.entries.length - 1) {
      this.index++
      return this.entries[this.index]
    }
    const draft = this.draft
    this.reset()
    return draft
  }

  reset() {
    this.index = null
    this.draft = ''
  }
}
