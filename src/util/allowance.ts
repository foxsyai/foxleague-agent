/**
 * Holds back a loop, never a person: `burst` calls may come at once, then one more every `everyMs`. Kept in memory,
 * so a restart starts with the whole burst again.
 */
export class Allowance {
  readonly burst: number
  readonly everyMs: number
  /** When the whole burst is there again. */
  private fullAt = 0
  /** The moment of a call booked ahead (book), while it has not come. */
  private bookedAt = 0

  constructor(burst: number, everyMs: number) {
    this.burst = burst
    this.everyMs = everyMs
  }

  /** How long until the next call may come: 0 when one may come now. */
  waitMs(now = Date.now()): number {
    // Never more than the whole burst is missing, also after a computer clock that was set back; a call booked ahead
    // whose moment has not come counts on top: else the cap would forget it and let a second call through (R1220C-2).
    const ahead = this.bookedAt > now ? 1 : 0
    this.fullAt = Math.min(this.fullAt, now + (this.burst + ahead) * this.everyMs)
    return Math.max(0, this.fullAt - now - (this.burst - 1) * this.everyMs)
  }

  /** Counts one call. */
  take(now = Date.now()): void {
    this.fullAt = Math.max(this.fullAt, now) + this.everyMs
  }

  /**
   * Books one call for the moment the next one may come and counts it now (Restore schedules its plan so): a call made
   * before that moment waits for the one after it. A second booking before that moment replaces the first, whose call
   * then never comes and counts nothing more. Returns how long until the booked call, in ms.
   */
  book(now = Date.now()): number {
    if (this.bookedAt > now) return this.bookedAt - now
    const wait = this.waitMs(now)
    this.take(now)
    this.bookedAt = now + wait
    return wait
  }
}
