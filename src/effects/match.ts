import type { EffectName, GestureName, Participation } from '../types';

export interface PendingEffect {
  gesture: GestureName;
  actor: 'participant' | 'partner';
  tMs: number;
  x: number;
  y: number;
}

export function effectForGesture(gesture: GestureName): EffectName | null {
  if (gesture === 'one_hand') return 'spotlight';
  if (gesture === 'two_hands') return 'light_show';
  if (gesture === 'pinch') return 'window_display';
  return null;
}

export function findMatch(
  participation: Participation,
  pending: PendingEffect[],
  gesture: GestureName,
  actor: 'participant' | 'partner',
  tMs: number,
  windowMs: number,
): PendingEffect | null {
  const recent = pending.filter((item) => item.gesture === gesture && tMs - item.tMs >= 0 && tMs - item.tMs <= windowMs);
  if (participation === 'joint') {
    return recent.find((item) => item.actor !== actor) ?? null;
  }
  return recent.find((item) => item.actor === actor) ?? null;
}

/** Joint and two-step effects are placed where the participant gestured when we know it. */
export function effectPoint(
  actor: 'participant' | 'partner',
  current: { x: number; y: number },
  previous: PendingEffect | null,
): { x: number; y: number } {
  if (actor === 'participant') return current;
  if (previous && previous.actor === 'participant') return { x: previous.x, y: previous.y };
  return current;
}

export function reactiveDelayMs(opts: {
  enabled: boolean;
  actor: 'participant' | 'partner';
  matched: boolean;
  gesture: GestureName;
  rand: () => number;
  minMs: number;
  maxMs: number;
}): number | null {
  if (!opts.enabled || opts.matched || opts.actor !== 'participant') return null;
  if (opts.gesture === 'swipe') return null;
  const span = Math.max(0, opts.maxMs - opts.minMs);
  return Math.round(opts.minMs + opts.rand() * span);
}
