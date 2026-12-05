function pickMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const types = ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];
  return types.find((type) => MediaRecorder.isTypeSupported(type)) ?? '';
}

interface Chunk {
  t: number;
  blob: Blob;
}

/** Records the mirror canvas and can cut out an 8 second slice. Stays in memory. */
export class ClipRecorder {
  private chunks: Chunk[] = [];
  private recorder: MediaRecorder | null = null;
  private mime = 'video/webm';
  private total = 0;
  private trimmed = false;
  private startedAt = 0;
  private endedAt = 0;
  readonly budgetBytes = 60_000_000;

  /** performance.now() when recording started and stopped (0 if it never ran). */
  get span(): { start: number; end: number } {
    return { start: this.chunks.length ? this.startedAt : 0, end: this.endedAt || performance.now() };
  }

  get available(): boolean {
    return this.chunks.length > 0;
  }

  start(canvas: HTMLCanvasElement): boolean {
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') return false;
    const mime = pickMime();
    let stream: MediaStream;
    try {
      stream = canvas.captureStream(15);
      this.recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 900_000 } : undefined);
    } catch {
      return false;
    }
    this.mime = mime || 'video/webm';
    this.startedAt = performance.now();
    this.recorder.ondataavailable = (event) => {
      if (!event.data || event.data.size === 0) return;
      this.chunks.push({ t: performance.now(), blob: event.data });
      this.total += event.data.size;
      this.trim();
    };
    this.recorder.start(500);
    return true;
  }

  async stop(): Promise<void> {
    const recorder = this.recorder;
    this.endedAt = performance.now();
    if (!recorder || recorder.state === 'inactive') return;
    await new Promise<void>((resolve) => {
      recorder.addEventListener('stop', () => resolve(), { once: true });
      recorder.stop();
    });
    recorder.stream.getTracks().forEach((track) => track.stop());
    this.recorder = null;
  }

  covers(t: number): boolean {
    if (!this.chunks.length) return false;
    if (!this.trimmed) return t >= this.startedAt && t <= (this.endedAt || performance.now());
    return this.chunks.some((chunk) => chunk.t >= t - 8000 && chunk.t <= t + 800);
  }

  build(start: number, end: number): Blob | null {
    if (!this.chunks.length) return null;
    const header = this.chunks[0].blob;
    const body = this.chunks.filter((chunk, index) => index > 0 && chunk.t >= start - 1000 && chunk.t <= end + 700);
    const parts = body.length ? [header, ...body.map((chunk) => chunk.blob)] : [header];
    return new Blob(parts, { type: this.mime });
  }

  clear(): void {
    this.chunks = [];
    this.total = 0;
  }

  private trim(): void {
    if (this.total <= this.budgetBytes) return;
    this.trimmed = true;
    const cutoff = performance.now() - 20000;
    const kept: Chunk[] = [];
    this.chunks.forEach((chunk, index) => {
      if (index === 0 || chunk.t >= cutoff) kept.push(chunk);
    });
    this.chunks = kept;
    this.total = kept.reduce((sum, chunk) => sum + chunk.blob.size, 0);
  }
}
