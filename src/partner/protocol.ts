import type { EffectName, GestureName } from '../types';

export interface PartnerLook {
  sunglasses: string | null;
  hats: string | null;
  colors: Record<string, number>;
}

/** Variant outcome the host chose for a shared effect, so both screens show the same thing. */
export interface SharedEffectPsc {
  intended: EffectName;
  delayMs: number;
  x: number;
  y: number;
  jitterX: number;
  jitterY: number;
  consistent: boolean;
}

export type LiveWire =
  | { type: 'hello'; seat: 'host' | 'guest' }
  | { type: 'welcome' }
  | { type: 'id'; pid: string; reply: boolean }
  | { type: 'full' }
  | { type: 'bye' }
  | { type: 'ping'; id: number; t0: number }
  | { type: 'pong'; id: number; t0: number; t1: number; t2: number }
  | ({ type: 'look' } & PartnerLook)
  | { type: 'gesture'; gesture: GestureName; sent: number }
  | { type: 'emoji'; code: string; sent: number }
  | { type: 'mic'; on: boolean }
  | { type: 'attempt'; name: EffectName; sent: number }
  | { type: 'effect'; name: EffectName; playAt: number; inMs?: number; psc?: SharedEffectPsc }
  | { type: 'cancel'; name: EffectName }
  | { type: 'finished' }
  /** Back from the cart: the person who pressed End is in the store again. */
  | { type: 'resumed' }
  /** Whether this person is in the try-on store now. The partner's voice is heard only while both are. */
  | { type: 'stage'; store: boolean }
  /** The media call dropped. The other side should drop its call and let the host offer again. */
  | { type: 'media_reset' }
  /** This person was stopped at the camera check and cannot go on. */
  | { type: 'blocked'; reason: 'camera' | 'no_face' };

/** Room codes are short and safe to put in a PeerJS id. */
export function sanitizeRoom(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const room = raw.trim().toLowerCase();
  return /^[a-z0-9]{4,12}$/.test(room) ? room : null;
}

export function hostPeerId(room: string): string {
  return `s4${room}`;
}

const ROOM_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export function randomRoom(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join('');
}

/**
 * NTP-style offset. Positive means the remote clock is ahead of the local clock.
 * t0 local send, t1 remote receive, t2 remote send, t3 local receive. All are Date.now().
 */
export function clockSample(t0: number, t1: number, t2: number, t3: number): { offset: number; rtt: number } {
  const offset = ((t1 - t0) + (t2 - t3)) / 2;
  const rtt = Math.max(0, (t3 - t0) - (t2 - t1));
  return { offset, rtt };
}

/**
 * Wall-clock instant, on the local Date.now() timeline, when both browsers should start the effect.
 * `offset` is remote clock minus local clock. The lead gives the play message time to arrive.
 */
export function sharedPlayDate(localWall: number, remoteWall: number, offset: number, leadMs = 300): number {
  const remoteAsLocal = remoteWall - offset;
  return Math.max(localWall, remoteAsLocal) + leadMs;
}

/** Remote Date.now() expressed on this machine's performance.now() timeline. */
export function remoteToLocalPerf(remoteDate: number, offset: number, nowDate = Date.now(), nowPerf = performance.now()): number {
  return nowPerf + (remoteDate - offset - nowDate);
}

export function isLiveWire(value: unknown): value is LiveWire {
  if (!value || typeof value !== 'object') return false;
  const type = (value as { type?: unknown }).type;
  return type === 'hello' || type === 'welcome' || type === 'full' || type === 'bye'
    || type === 'ping' || type === 'pong' || type === 'look' || type === 'gesture' || type === 'emoji' || type === 'mic'
    || type === 'attempt' || type === 'effect' || type === 'id' || type === 'cancel' || type === 'finished' || type === 'resumed'
    || type === 'media_reset' || type === 'stage' || type === 'blocked';
}
