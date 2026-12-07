import { rmsLevel } from './audioLevel';

/**
 * RMS of a microphone or remote track.
 * The measured tracks are clones, so the <audio> element keeps the originals.
 * Tapping the same track from Web Audio silences that element in Chrome while it still reports "playing".
 */
export class LevelMeter {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private clones: MediaStreamTrack[] = [];
  private samples = new Uint8Array(0);
  level = 0;

  get state(): AudioContextState | 'none' {
    return this.ctx?.state ?? 'none';
  }

  attach(stream: MediaStream | null): void {
    this.close();
    const tracks = stream?.getAudioTracks().filter((track) => track.readyState !== 'ended') ?? [];
    if (tracks.length === 0) return;
    const Ctx = window.AudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.clones = tracks.map((track) => track.clone());
    const source = ctx.createMediaStreamSource(new MediaStream(this.clones));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    this.analyser = analyser;
    this.samples = new Uint8Array(analyser.fftSize);
    void ctx.resume().catch(() => undefined);
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  /** 0 is silence. A speaking voice is usually above 0.02. */
  read(): number {
    if (!this.analyser || !this.ctx || this.ctx.state !== 'running') {
      this.level = 0;
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.samples);
    this.level = rmsLevel(this.samples);
    return this.level;
  }

  close(): void {
    this.clones.forEach((track) => track.stop());
    this.clones = [];
    this.analyser = null;
    this.level = 0;
    const ctx = this.ctx;
    this.ctx = null;
    if (ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
  }
}
