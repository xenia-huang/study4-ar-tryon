import type { EffectName, GestureName, Participation } from '../types';

/** The body gesture that confirms an effect. Both conditions use this same gesture. */
export function confirmGesture(name: EffectName): GestureName {
  if (name === 'spotlight') return 'one_hand';
  if (name === 'light_show') return 'two_hands';
  return 'pinch';
}

export function confirmLabel(name: EffectName): string {
  const gesture = confirmGesture(name);
  if (gesture === 'one_hand') return 'Raise one hand';
  if (gesture === 'two_hands') return 'Raise both hands';
  return 'Pinch to confirm';
}

export interface EffectClock {
  attempt: { name: EffectName; at: number } | null;
  partnerGesture: { gesture: GestureName; at: number } | null;
  matchedUntil: number;
}

export type EffectLog = 'effect_attempt' | 'effect_partner_match' | 'effect_triggered';

export function freshEffectClock(): EffectClock {
  return { attempt: null, partnerGesture: null, matchedUntil: 0 };
}

export interface EffectStep {
  clock: EffectClock;
  logs: { type: EffectLog; name: EffectName }[];
  trigger: EffectName | null;
  source: 'joint' | 'two_step' | null;
  status: 'idle' | 'waiting' | 'matched';
}

/**
 * A pinch on an effect option only records an attempt.
 * Individual: the participant then performs that effect's confirm gesture within the window.
 * Joint: the partner performs that same gesture within the window.
 * One pinch by itself never triggers.
 */
export function stepEffect(
  clock: EffectClock,
  args: {
    participation: Participation;
    now: number;
    windowMs: number;
    sameSelectionPinch?: boolean;
    input:
      | { type: 'select'; name: EffectName }
      | { type: 'gesture'; gesture: GestureName; actor: 'participant' | 'partner' };
  },
): EffectStep {
  const windowMs = args.windowMs;
  let attempt = clock.attempt && args.now - clock.attempt.at <= windowMs ? clock.attempt : null;
  let partnerGesture = clock.partnerGesture && args.now - clock.partnerGesture.at <= windowMs ? clock.partnerGesture : null;
  const logs: EffectStep['logs'] = [];
  let trigger: EffectName | null = null;
  let source: EffectStep['source'] = null;
  let matchedUntil = clock.matchedUntil;

  const finish = (name: EffectName, kind: 'joint' | 'two_step') => {
    if (kind === 'joint') logs.push({ type: 'effect_partner_match', name });
    logs.push({ type: 'effect_triggered', name });
    trigger = name;
    source = kind;
    attempt = null;
    partnerGesture = null;
    matchedUntil = args.now + 1600;
  };

  if (args.input.type === 'select') {
    const name = args.input.name;
    logs.push({ type: 'effect_attempt', name });
    const partnerHit = args.participation !== 'individual'
      && partnerGesture
      && partnerGesture.gesture === confirmGesture(name);
    if (partnerHit) finish(name, 'joint');
    else attempt = { name, at: args.now };
  } else if (!args.sameSelectionPinch) {
    const { gesture, actor } = args.input;
    if (actor === 'partner') {
      partnerGesture = { gesture, at: args.now };
      if (args.participation !== 'individual' && attempt && gesture === confirmGesture(attempt.name)) {
        finish(attempt.name, 'joint');
      }
    } else if (args.participation === 'individual' && attempt && gesture === confirmGesture(attempt.name)) {
      finish(attempt.name, 'two_step');
    }
  }

  const next = { attempt, partnerGesture, matchedUntil };
  const status: EffectStep['status'] = matchedUntil > args.now ? 'matched' : attempt ? 'waiting' : 'idle';
  return { clock: next, logs, trigger, source, status };
}
