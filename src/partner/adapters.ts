import type { ScriptAction } from '../types';

export interface PartnerAdapter {
  readonly kind: 'scripted' | 'watch' | 'null' | 'live';
  start(now: number): void;
  tick(now: number): void;
  stop(): void;
}

class ScriptClock {
  private index = 0;
  private origin = 0;
  constructor(
    private actions: ScriptAction[],
    private emit: (action: ScriptAction) => void,
  ) {}

  start(now: number): void {
    this.origin = now;
    this.index = 0;
  }

  tick(now: number): void {
    const t = now - this.origin;
    while (this.index < this.actions.length && this.actions[this.index].tMs <= t) {
      this.emit(this.actions[this.index]);
      this.index += 1;
    }
  }
}

export class ScriptedPartner implements PartnerAdapter {
  readonly kind = 'scripted' as const;
  private clock: ScriptClock;
  constructor(actions: ScriptAction[], emit: (action: ScriptAction) => void) {
    this.clock = new ScriptClock(actions, emit);
  }
  start(now: number): void {
    this.clock.start(now);
  }
  tick(now: number): void {
    this.clock.tick(now);
  }
  stop(): void {}
}

/** Same timetable as the scripted partner. The session must ignore store-changing actions. */
export class WatchOnlyPartner implements PartnerAdapter {
  readonly kind = 'watch' as const;
  private clock: ScriptClock;
  constructor(actions: ScriptAction[], emit: (action: ScriptAction) => void) {
    this.clock = new ScriptClock(actions, emit);
  }
  start(now: number): void {
    this.clock.start(now);
  }
  tick(now: number): void {
    this.clock.tick(now);
  }
  stop(): void {}
}

export class NullPartner implements PartnerAdapter {
  readonly kind = 'null' as const;
  start(): void {}
  tick(): void {}
  stop(): void {}
}

/**
 * v1 stub. There is no signaling server and no second client.
 * A later live mode can implement connect / sendGesture / sendEmoji / onRemote.
 */
export class LivePartner implements PartnerAdapter {
  readonly kind = 'live' as const;
  /** Remote camera. The joint panel shows this instead of the scripted feed. */
  stream: MediaStream | null = null;
  private remote: ((message: unknown) => void) | null = null;

  attachStream(stream: MediaStream | null): void {
    this.stream = stream;
  }

  connect(): Promise<void> {
    return Promise.reject(new Error('LivePartner is not implemented in v1.'));
  }

  sendGesture(_gesture: unknown): void {
    throw new Error('LivePartner is not implemented in v1.');
  }

  sendEmoji(_code: string): void {
    throw new Error('LivePartner is not implemented in v1.');
  }

  onRemote(handler: (message: unknown) => void): void {
    this.remote = handler;
  }

  start(): void {}
  tick(): void {}
  stop(): void {
    this.remote = null;
  }

  /** Present so a later transport can see whether a listener was registered. */
  hasRemote(): boolean {
    return this.remote != null;
  }
}

export function createPartner(
  participation: 'joint' | 'individual' | 'watch',
  actions: ScriptAction[],
  emit: (action: ScriptAction) => void,
): PartnerAdapter {
  if (participation === 'joint') return new ScriptedPartner(actions, emit);
  if (participation === 'watch') return new WatchOnlyPartner(actions, emit);
  return new NullPartner();
}

const STORE_ACTIONS = new Set(['browse', 'tryon', 'remove', 'color', 'lighting', 'gesture']);

export function partnerActionTouchesStore(action: ScriptAction, kind: PartnerAdapter['kind']): boolean {
  return kind === 'scripted' && STORE_ACTIONS.has(action.action);
}
