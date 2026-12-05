import type { ActionIntent, ConditionPlan, PscConfig, PscParams, PscProfileId } from '../types';

export interface PscContext {
  /** Parameters the assigned condition asks for. The hook may ignore them. */
  params: PscParams;
  /** Deterministic 0–1 value for a future consistency roll. Unused in this build. */
  rand: () => number;
  actionIndex: number;
}

export interface PscOutcome {
  intended: ActionIntent;
  actual: ActionIntent;
  delayMs: number;
  jitterX: number;
  jitterY: number;
  consistent: boolean;
  configured: PscParams;
}

export interface ResolvedPsc {
  params: PscParams;
  appliedProfile: PscProfileId;
  assignedProfile: PscProfileId;
  /** True when the assigned profile asks for something this build does not do (location jitter, inconsistency, yoked replay). */
  deferred: boolean;
  implementation: 'high-baseline' | 'delay';
}

/**
 * Choose which PSC parameter block a condition points at.
 * Low-PSC profiles stay in config. This build still reports them as deferred.
 */
export function resolveSessionPsc(plan: ConditionPlan, psc: PscConfig): ResolvedPsc {
  const assigned = plan.assignedProfile;
  const params = { ...psc.profiles[assigned] };
  // Yoked replay is not built: those sessions run as high PSC.
  if (params.yokedReplay) {
    return { params: { ...psc.profiles.A }, appliedProfile: 'A', assignedProfile: assigned, deferred: true, implementation: 'high-baseline' };
  }
  const unbuilt = params.locationJitterPx > 0 || params.consistency < 1 || params.delayJitterMs > 0;
  return {
    params,
    appliedProfile: assigned,
    assignedProfile: assigned,
    deferred: unbuilt,
    implementation: params.responseDelayMs > 0 ? 'delay' : 'high-baseline',
  };
}

/**
 * HIGH-PSC BASELINE HOOK.
 *
 * This is the only function that should change when low PSC is added.
 * It already receives delay, location jitter, consistency, and a seeded random
 * source. This build does not apply those numbers: every outcome is immediate,
 * placed on the gesture, and consistent with the mapping.
 *
 * To enable low PSC later, honor `ctx.params` here (wait `responseDelayMs`,
 * offset cues by `locationJitterPx`, and on a failed consistency roll remap to
 * another legal outcome). Do not drop the visual event. Yoked replay (profile D)
 * is a separate path and is not implemented.
 */
export function applyPsc(intended: ActionIntent, ctx: PscContext): PscOutcome {
  void ctx.rand;
  void ctx.actionIndex;
  return {
    intended,
    actual: { ...intended },
    // Low PSC, this build: every store response waits responseDelayMs. Location jitter and inconsistency are not applied yet.
    delayMs: Math.max(0, ctx.params.responseDelayMs || 0),
    jitterX: 0,
    jitterY: 0,
    consistent: true,
    configured: ctx.params,
  };
}

/** Schedules the visible result. A delay of 0 runs in the same turn. */
export function runAfterPscDelay(outcome: PscOutcome, apply: () => void): void {
  if (outcome.delayMs > 0) {
    globalThis.setTimeout(apply, outcome.delayMs);
    return;
  }
  apply();
}
