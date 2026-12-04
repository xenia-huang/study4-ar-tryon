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

export function confirmPhrase(name: EffectName): string {
  const gesture = confirmGesture(name);
  if (gesture === 'one_hand') return 'raise one hand';
  if (gesture === 'two_hands') return 'raise both hands';
  return 'pinch';
}

export function effectTitle(name: EffectName): string {
  if (name === 'spotlight') return 'Spotlight';
  if (name === 'light_show') return 'Light show';
  return 'Window display';
}

/** Individual step 2. It names only the participant's own confirm gesture. */
export function soloStepPrompt(name: EffectName): string {
  if (name === 'window_display') return 'Step 2 of 2: pinch again to start Window display';
  if (name === 'spotlight') return 'Step 2 of 2: raise one hand to start Spotlight';
  return 'Step 2 of 2: raise both hands to start Light show';
}

export interface EffectClock {
  attempt: { name: EffectName; at: number } | null;
  /** When the participant performed the confirm gesture while this attempt was armed. */
  selfAt: number | null;
  partnerGesture: { gesture: GestureName; at: number } | null;
  matchedUntil: number;
}

export type EffectLog = 'effect_attempt' | 'effect_partner_match' | 'effect_triggered';

export function freshEffectClock(): EffectClock {
  return { attempt: null, selfAt: null, partnerGesture: null, matchedUntil: 0 };
}

export interface EffectStep {
  clock: EffectClock;
  logs: { type: EffectLog; name: EffectName }[];
  trigger: EffectName | null;
  source: 'joint' | 'two_step' | null;
  status: 'idle' | 'waiting' | 'matched';
}

/**
 * Pinching an effect option only arms it.
 * Individual: the participant then performs that effect's confirm gesture within the window.
 * Joint: the participant and the partner both perform that same gesture within the window.
 * A pinch by itself never triggers. While an attempt is armed, a raise is only a confirm.
 */
export function stepEffect(
  clock: EffectClock,
  args: {
    participation: Participation;
    now: number;
    windowMs: number;
    /** Tutorial lets the participant finish alone so practice does not wait for a partner. */
    tutorial?: boolean;
    sameSelectionPinch?: boolean;
    input:
      | { type: 'select'; name: EffectName }
      | { type: 'gesture'; gesture: GestureName; actor: 'participant' | 'partner' };
  },
): EffectStep {
  const windowMs = args.windowMs;
  let attempt = clock.attempt && args.now - clock.attempt.at <= windowMs ? clock.attempt : null;
  let selfAt = attempt && clock.selfAt != null && args.now - clock.selfAt <= windowMs ? clock.selfAt : null;
  let partnerGesture = clock.partnerGesture && args.now - clock.partnerGesture.at <= windowMs ? clock.partnerGesture : null;
  const logs: EffectStep['logs'] = [];
  let trigger: EffectName | null = null;
  let source: EffectStep['source'] = null;
  let matchedUntil = clock.matchedUntil;
  const solo = args.participation === 'individual' || args.tutorial;

  const finish = (name: EffectName, kind: 'joint' | 'two_step') => {
    if (kind === 'joint') logs.push({ type: 'effect_partner_match', name });
    logs.push({ type: 'effect_triggered', name });
    trigger = name;
    source = kind;
    attempt = null;
    selfAt = null;
    partnerGesture = null;
    matchedUntil = args.now + 1600;
  };

  if (args.input.type === 'select') {
    logs.push({ type: 'effect_attempt', name: args.input.name });
    attempt = { name: args.input.name, at: args.now };
    selfAt = null;
    matchedUntil = 0;
  } else if (!args.sameSelectionPinch && attempt) {
    const { gesture, actor } = args.input;
    const needed = confirmGesture(attempt.name);
    if (actor === 'partner') {
      partnerGesture = { gesture, at: args.now };
      if (!solo && gesture === needed && selfAt != null && args.now - selfAt <= windowMs) finish(attempt.name, 'joint');
    } else if (gesture === needed) {
      if (solo) finish(attempt.name, 'two_step');
      else {
        selfAt = args.now;
        if (partnerGesture && partnerGesture.gesture === needed && args.now - partnerGesture.at <= windowMs) {
          finish(attempt.name, 'joint');
        }
      }
    }
  } else if (!args.sameSelectionPinch && args.input.type === 'gesture' && args.input.actor === 'partner') {
    partnerGesture = { gesture: args.input.gesture, at: args.now };
  }

  const next = { attempt, selfAt, partnerGesture, matchedUntil };
  const status: EffectStep['status'] = matchedUntil > args.now ? 'matched' : attempt ? 'waiting' : 'idle';
  return { clock: next, logs, trigger, source, status };
}
