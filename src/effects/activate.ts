import type { EffectName, GestureName, Participation } from '../types';

/**
 * Effects start with a pinch on the effect option.
 * Individual: one pinch starts it.
 * Joint: both people pinch the same effect within the window (effectWindowMs, 2 s).
 * Raising hands never starts or confirms an effect.
 */
export function confirmLabel(participation: Participation): string {
  return participation === 'joint' ? 'Both pinch' : 'Pinch';
}

export function effectTitle(name: EffectName): string {
  if (name === 'spotlight') return 'Spotlight';
  if (name === 'light_show') return 'Light show';
  return 'Window display';
}

export interface EffectClock {
  /** The pending joint pick: who pinched first, which effect, when. */
  attempt: { name: EffectName; at: number; by: 'self' | 'partner' } | null;
  selfPick: { name: EffectName; at: number } | null;
  partnerPick: { name: EffectName; at: number } | null;
  matchedUntil: number;
}

export type EffectLog = 'effect_attempt' | 'effect_partner_attempt' | 'effect_partner_match' | 'effect_triggered';

export function freshEffectClock(): EffectClock {
  return { attempt: null, selfPick: null, partnerPick: null, matchedUntil: 0 };
}

export interface EffectStep {
  clock: EffectClock;
  logs: { type: EffectLog; name: EffectName }[];
  trigger: EffectName | null;
  source: 'joint' | 'solo' | null;
  status: 'idle' | 'waiting' | 'matched';
}

export type EffectInput =
  | { type: 'select'; name: EffectName; actor?: 'participant' | 'partner' }
  | { type: 'gesture'; gesture: GestureName; actor: 'participant' | 'partner' };

export function stepEffect(
  clock: EffectClock,
  args: {
    participation: Participation;
    now: number;
    windowMs: number;
    /** Tutorial practice is always solo so nobody waits for a partner. */
    tutorial?: boolean;
    input: EffectInput;
  },
): EffectStep {
  const { now, windowMs } = args;
  const live = <T extends { at: number }>(value: T | null) => (value && now - value.at <= windowMs ? value : null);
  let attempt = live(clock.attempt);
  let selfPick = live(clock.selfPick);
  let partnerPick = live(clock.partnerPick);
  let matchedUntil = clock.matchedUntil;
  const logs: EffectStep['logs'] = [];
  let trigger: EffectName | null = null;
  let source: EffectStep['source'] = null;
  const solo = args.participation !== 'joint' || !!args.tutorial;

  const finish = (name: EffectName, kind: 'joint' | 'solo') => {
    if (kind === 'joint') logs.push({ type: 'effect_partner_match', name });
    logs.push({ type: 'effect_triggered', name });
    trigger = name;
    source = kind;
    attempt = null;
    selfPick = null;
    partnerPick = null;
    matchedUntil = now + 1600;
  };

  if (args.input.type === 'select') {
    const { name } = args.input;
    const actor = args.input.actor ?? 'participant';
    if (actor === 'participant') {
      if (solo) finish(name, 'solo');
      else {
        selfPick = { name, at: now };
        if (partnerPick?.name === name) finish(name, 'joint');
        else {
          logs.push({ type: 'effect_attempt', name });
          attempt = { name, at: now, by: 'self' };
          matchedUntil = 0;
        }
      }
    } else if (!solo) {
      partnerPick = { name, at: now };
      if (selfPick?.name === name) finish(name, 'joint');
      else {
        logs.push({ type: 'effect_partner_attempt', name });
        if (!attempt || attempt.by === 'partner') attempt = { name, at: now, by: 'partner' };
      }
    }
  }

  const next = { attempt, selfPick, partnerPick, matchedUntil };
  const status: EffectStep['status'] = matchedUntil > now ? 'matched' : attempt ? 'waiting' : 'idle';
  return { clock: next, logs, trigger, source, status };
}
