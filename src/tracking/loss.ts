/**
 * Counts a loss only after it lasts past `graceMs`.
 * Once the loss qualifies, the counted span includes the grace window,
 * because the face was already absent then. Flicker shorter than the grace is ignored.
 */
export class LossClock {
  lostMs = 0;
  private pendingStart: number | null = null;
  private openStart: number | null = null;

  constructor(private graceMs: number) {}

  /** Returns 'start' or 'end' when an interval opens or closes. */
  update(ok: boolean, now: number): 'start' | 'end' | null {
    if (ok) {
      this.pendingStart = null;
      if (this.openStart != null) {
        this.lostMs += now - this.openStart;
        this.openStart = null;
        return 'end';
      }
      return null;
    }
    if (this.openStart != null) return null;
    if (this.pendingStart == null) {
      this.pendingStart = now;
      if (this.graceMs <= 0) {
        this.openStart = now;
        return 'start';
      }
      return null;
    }
    if (now - this.pendingStart >= this.graceMs) {
      this.openStart = this.pendingStart;
      return 'start';
    }
    return null;
  }

  total(now: number): number {
    if (this.openStart == null) return this.lostMs;
    return this.lostMs + (now - this.openStart);
  }
}
