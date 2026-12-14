import type { ActionIntent, Catalog, ConditionPlan, EffectName, PscConfig, PscParams, PscProfileId } from '../types';

export interface PscContext {
  /** Parameters the assigned condition asks for. The hook may ignore them. */
  params: PscParams;
  /** Deterministic 0–1 random source (seeded by pid and action number). */
  rand: () => number;
  actionIndex: number;
  /** Needed to pick a different legal outcome on an inconsistent roll. */
  catalog?: Catalog;
  lightingLabels?: string[];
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
  implementation: 'high-baseline' | 'low-psc';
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
  const unbuilt = params.delayJitterMs > 0 || params.jitterTryOn;
  return {
    params,
    appliedProfile: assigned,
    assignedProfile: assigned,
    deferred: unbuilt,
    implementation: params.responseDelayMs > 0 || params.locationJitterPx > 0 || params.consistency < 1 ? 'low-psc' : 'high-baseline',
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
  const p = ctx.params;
  // Profile F (IL and JL): the three effect buttons are only late. They stay where they are and play the effect that was picked.
  const delayOnly = intended.action === 'effect' && !!p.effectsDelayOnly;
  // 1. Late: every response waits responseDelayMs.
  const delayMs = Math.max(0, p.responseDelayMs || 0);
  // 2. Less predictable place: labels and effects appear up to locationJitterPx away from the gesture.
  const jitter = delayOnly ? 0 : Math.max(0, p.locationJitterPx || 0);
  const jitterX = jitter ? Math.round((ctx.rand() * 2 - 1) * jitter) : 0;
  const jitterY = jitter ? Math.round((ctx.rand() * 2 - 1) * jitter) : 0;
  // 3. Not always the same result: with probability 1 - consistency, a different legal outcome.
  let actual: ActionIntent = { ...intended };
  let consistent = true;
  if (!delayOnly && p.consistency < 1 && ctx.rand() > p.consistency) {
    const other = remap(intended, ctx);
    if (other) {
      actual = other;
      consistent = false;
    }
  }
  return { intended, actual, delayMs, jitterX, jitterY, consistent, configured: p };
}

const EFFECTS: EffectName[] = ['spotlight', 'window_display', 'light_show'];

function pickOther(count: number, current: number, rand: () => number): number {
  if (count < 2) return current;
  const step = 1 + Math.floor(rand() * (count - 1));
  return (current + step) % count;
}

/** A different outcome of the same kind of action. Remove is left as it is. */
function remap(intent: ActionIntent, ctx: PscContext): ActionIntent | null {
  const catalog = ctx.catalog;
  if (intent.action === 'effect' && intent.effect) {
    const effect = EFFECTS[pickOther(EFFECTS.length, EFFECTS.indexOf(intent.effect), ctx.rand)];
    return { ...intent, effect, to: effect };
  }
  if (intent.action === 'lighting' && intent.lightingIndex != null && ctx.lightingLabels?.length) {
    const index = pickOther(ctx.lightingLabels.length, intent.lightingIndex, ctx.rand);
    return { ...intent, lightingIndex: index, to: ctx.lightingLabels[index] };
  }
  if (!catalog) return null;
  if (intent.action === 'color' && intent.itemId && intent.colorIndex != null) {
    const item = [...catalog.sunglasses, ...catalog.hats].find((entry) => entry.id === intent.itemId);
    if (!item || item.colors.length < 2) return null;
    const index = pickOther(item.colors.length, intent.colorIndex, ctx.rand);
    return { ...intent, colorIndex: index, to: item.colors[index].id };
  }
  if ((intent.action === 'tryon' || intent.action === 'browse') && (intent.rail || intent.itemId)) {
    const rail = intent.rail ?? (catalog.sunglasses.some((entry) => entry.id === intent.itemId) ? 'sunglasses' : 'hats');
    const items = catalog[rail];
    const wanted = intent.action === 'tryon' ? intent.itemId : intent.to;
    const index = items.findIndex((entry) => entry.id === wanted);
    if (index < 0) return null;
    const other = items[pickOther(items.length, index, ctx.rand)];
    return intent.action === 'tryon' ? { ...intent, itemId: other.id, to: other.id } : { ...intent, to: other.id };
  }
  return null;
}

/** Schedules the visible result. A delay of 0 runs in the same turn. */
export function runAfterPscDelay(outcome: PscOutcome, apply: () => void): void {
  if (outcome.delayMs > 0) {
    globalThis.setTimeout(apply, outcome.delayMs);
    return;
  }
  apply();
}
