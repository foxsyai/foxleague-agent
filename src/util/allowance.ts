/**
 * Holds back a loop, never a person: `burst` calls may come at once, then one more every `everyMs`. Kept in memory,
 * so a restart starts with the whole burst again.
 */
export class Allowance {
  readonly burst: number
  readonly everyMs: number
  /** When the whole burst is there again. */
  private fullAt = 0

  constructor(burst: number, everyMs: number) {
    this.burst = burst
    this.everyMs = everyMs
  }

  /** How long until the next call may come: 0 when one may come now. */
  waitMs(now = Date.now()): number {
    // Never more than the whole burst is missing, also after a computer clock that was set back.
    this.fullAt = Math.min(this.fullAt, now + this.burst * this.everyMs)
    return Math.max(0, this.fullAt - now - (this.burst - 1) * this.everyMs)
  }

  /** Counts one call. */
  take(now = Date.now()): void {
    this.fullAt = Math.max(this.fullAt, now) + this.everyMs
  }
}
