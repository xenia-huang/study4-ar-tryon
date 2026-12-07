import { rmsLevel } from './audioLevel';

/**
 * RMS of a microphone or remote track.
 * The remote meter clones its track so Web Audio does not take the sound away from the <audio> element.
 * The local meter reads the original track: a clone of a Windows microphone often stays silent.
 * The AudioContext is created in the user click and reused. A new context after `await` starts suspended,
 * and a suspended context reads as silence even when the microphone is open.
 */
export class LevelMeter {
  private ctx: AudioContext | null = null;
  private ownsContext = false;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private clones: MediaStreamTrack[] = [];
  private samples = new Uint8Array(0);
  level = 0;

  get state(): AudioContextState | 'none' {
    return this.ctx?.state ?? 'none';
  }

  /** Call synchronously inside the click, before any await. */
  prime(shared?: AudioContext | null): AudioContext | null {
    if (shared && shared.state !== 'closed') {
      if (this.ctx && this.ctx !== shared && this.ownsContext && this.ctx.state !== 'closed') void this.ctx.close().catch(() => undefined);
      this.ctx = shared;
      this.ownsContext = false;
    } else if (!this.ctx || this.ctx.state === 'closed') {
      if (typeof AudioContext === 'undefined') return null;
      this.ctx = new AudioContext();
      this.ownsContext = true;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
    return this.ctx;
  }

  /**
   * @param clone Remote playback must be measured on a copy. The local mic is measured on the original track.
   */
  attach(stream: MediaStream | null, shared?: AudioContext | null, clone = true): void {
    this.detachGraph();
    if (shared) this.prime(shared);
    const tracks = stream?.getAudioTracks().filter((track) => track.readyState === 'live' && track.enabled) ?? [];
    const ctx = this.ctx;
    if (!ctx || tracks.length === 0) return;
    const measured = clone ? tracks.map((track) => track.clone()) : tracks;
    if (clone) this.clones = measured;
    const source = ctx.createMediaStreamSource(new MediaStream(measured));
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    this.source = source;
    this.analyser = analyser;
    this.samples = new Uint8Array(analyser.fftSize);
    if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  }

  resume(): void {
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  /** 0 is silence or a context that is not running. */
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
    this.detachGraph();
    const ctx = this.ctx;
    this.ctx = null;
    if (this.ownsContext && ctx && ctx.state !== 'closed') void ctx.close().catch(() => undefined);
    this.ownsContext = false;
  }

  private detachGraph(): void {
    this.source?.disconnect();
    this.source = null;
    this.analyser = null;
    this.clones.forEach((track) => track.stop());
    this.clones = [];
    this.level = 0;
  }
}
