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
  appliedProfile: 'A';
  assignedProfile: PscProfileId;
  deferred: boolean;
  implementation: 'high-baseline';
}

/**
 * Choose which PSC parameter block a condition points at.
 * Low-PSC profiles stay in config. This build still reports them as deferred.
 */
export function resolveSessionPsc(plan: ConditionPlan, psc: PscConfig): ResolvedPsc {
  const assigned = plan.assignedProfile;
  const params = { ...psc.profiles[assigned] };
  return {
    params,
    appliedProfile: 'A',
    assignedProfile: assigned,
    deferred: assigned !== 'A' || params.yokedReplay === true,
    implementation: 'high-baseline',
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
    delayMs: 0,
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
