export interface ClipMark {
  startTMs: number;
  durationMs: number;
  saved: boolean;
}

export class ClipBook {
  marks: ClipMark[] = [];

  constructor(
    private max: number,
    private durationMs: number,
  ) {}

  mark(tMs: number): { ok: boolean; index: number; reason?: 'full' } {
    if (this.marks.length >= this.max) return { ok: false, index: -1, reason: 'full' };
    const startTMs = Math.max(0, tMs - this.durationMs);
    this.marks.push({ startTMs, durationMs: tMs - startTMs, saved: false });
    return { ok: true, index: this.marks.length - 1 };
  }

  discard(index: number): boolean {
    if (index < 0 || index >= this.marks.length) return false;
    this.marks.splice(index, 1);
    return true;
  }

  /** Returns true only the first time a mark is saved to the device. */
  save(index: number): boolean {
    const mark = this.marks[index];
    if (!mark || mark.saved) return false;
    mark.saved = true;
    return true;
  }

  get savedCount(): number {
    return this.marks.filter((mark) => mark.saved).length;
  }
}
