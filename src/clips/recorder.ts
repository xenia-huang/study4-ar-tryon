import fixWebmDuration from 'fix-webm-duration';

function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const types = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

interface Segment {
  start: number;
  end: number;
  blob: Blob;
}

/**
 * Records the mirror canvas as short, complete video files (one MediaRecorder per segment),
 * so every clip plays on its own. Two recorders run 4 s apart, so any moment sits well inside
 * some segment. Segments with nothing worth keeping are dropped as soon as they finish.
 */
export class ClipRecorder {
  private stream: MediaStream | null = null;
  private segments: Segment[] = [];
  /** Recent segments with nothing special in them, kept so the clips page can always offer three clips. */
  private spare: Segment[] = [];
  readonly maxSpare = 12;
  private live = new Set<MediaRecorder>();
  /** Segments still having their duration written in. */
  private pending = new Set<Promise<void>>();
  private timers: number[] = [];
  private mime = 'video/webm';
  private running = false;
  private startedAt = 0;
  private endedAt = 0;
  private segmentMs = 8000;
  private wanted: (start: number, end: number) => boolean = () => true;
  readonly maxSegments = 40;

  /** performance.now() when recording started and stopped (0 if it never ran). */
  get span(): { start: number; end: number } {
    return { start: this.startedAt, end: this.endedAt || performance.now() };
  }

  get available(): boolean {
    return this.segments.length > 0 || this.spare.length > 0;
  }

  /**
   * Extra clips to fill the page up to `count`: kept segments not used yet, then plain ones,
   * each preferring segments that do not overlap what is already shown.
   */
  fillers(used: { start: number; end: number; blob: Blob }[], count: number): Segment[] {
    const out: Segment[] = [];
    const taken = new Set(used.map((clip) => clip.blob));
    const shown = [...used];
    for (const pool of [this.segments, this.spare]) {
      for (const pass of [false, true]) {
        for (const segment of pool) {
          if (out.length >= count) return out;
          if (taken.has(segment.blob)) continue;
          const overlaps = shown.some((clip) => segment.start < clip.end && clip.start < segment.end);
          if (overlaps && !pass) continue;
          out.push(segment);
          taken.add(segment.blob);
          shown.push(segment);
        }
      }
    }
    return out;
  }

  /** `wanted` decides, when a segment ends, whether anything in it is worth keeping. */
  get isRunning(): boolean {
    return this.running;
  }

  /** `continueSpan`: recording again after a pause (Back from the cart) keeps the original start, so earlier moments stay in the span. */
  start(canvas: HTMLCanvasElement, segmentMs = 8000, wanted?: (start: number, end: number) => boolean, continueSpan = false): boolean {
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') return false;
    try {
      this.stream = canvas.captureStream(15);
    } catch {
      return false;
    }
    this.mime = pickMime() || 'video/webm';
    this.segmentMs = segmentMs;
    if (wanted) this.wanted = wanted;
    this.running = true;
    if (!continueSpan || !this.startedAt) this.startedAt = performance.now();
    this.endedAt = 0;
    this.loop();
    this.timers.push(window.setTimeout(() => this.loop(), segmentMs / 2));
    return true;
  }

  private loop(): void {
    if (!this.running || !this.stream) return;
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(this.stream, { mimeType: this.mime, videoBitsPerSecond: 900_000 });
    } catch {
      return;
    }
    const parts: Blob[] = [];
    const start = performance.now();
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) parts.push(event.data);
    };
    recorder.onstop = () => {
      this.live.delete(recorder);
      const end = performance.now();
      if (parts.length && end - start > 1500) {
        const keep = this.wanted(start, end);
        const raw = new Blob(parts, { type: this.mime });
        // MediaRecorder leaves the duration out of the file, so players cannot show or seek it. Write it in.
        const job = fixWebmDuration(raw, end - start, { logger: false })
          .catch(() => raw)
          .then((blob) => {
            if (keep) {
              this.segments.push({ start, end, blob });
              this.segments.sort((a, b) => a.start - b.start);
              if (this.segments.length > this.maxSegments) this.segments.shift();
            } else {
              this.spare.push({ start, end, blob });
              if (this.spare.length > this.maxSpare) this.spare.shift();
            }
          })
          .finally(() => this.pending.delete(job));
        this.pending.add(job);
      }
    };
    this.live.add(recorder);
    recorder.start();
    this.timers.push(window.setTimeout(() => {
      if (recorder.state !== 'inactive') recorder.stop();
      this.loop();
    }, this.segmentMs));
  }

  async stop(): Promise<void> {
    this.running = false;
    this.endedAt = performance.now();
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers = [];
    await Promise.all([...this.live].map((recorder) => new Promise<void>((resolve) => {
      if (recorder.state === 'inactive') return resolve();
      recorder.addEventListener('stop', () => resolve(), { once: true });
      recorder.stop();
    })));
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    await Promise.all([...this.pending]);
  }

  covers(t: number): boolean {
    return t >= this.startedAt && t <= (this.endedAt || performance.now());
  }

  /** The kept segment that best covers [start, end]. */
  segmentFor(start: number, end: number): Segment | null {
    let best: Segment | null = null;
    let bestScore = -Infinity;
    for (const segment of [...this.segments, ...this.spare]) {
      const overlap = Math.min(end, segment.end) - Math.max(start, segment.start);
      if (overlap > bestScore) {
        best = segment;
        bestScore = overlap;
      }
    }
    return best && bestScore > 0 ? best : null;
  }

  build(start: number, end: number): Blob | null {
    return this.segmentFor(start, end)?.blob ?? null;
  }

  clear(): void {
    this.segments = [];
    this.spare = [];
  }
}
