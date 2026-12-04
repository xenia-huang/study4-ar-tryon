import type { Actor, Phase, StudyEvent } from '../types';

export interface SummaryNumbers {
  tutok: boolean;
  tutorialMs: number;
  storeMs: number;
  storeStartedAt: string | null;
  storeEndedAt: string | null;
  trackingLostMs: number;
  trackingLostPct: number;
  handLostMs: number;
  gesturesN: number;
  effectsN: number;
  jointEffectsN: number;
  twoStepEffectsN: number;
  clipsSaved: number;
  clipsMarked: number;
  emojiSent: number;
  partnerActionsN: number;
  meanDelayMsApplied: number;
  inconsistentN: number;
  itemsTriedN: number;
}

export class Logger {
  events: StudyEvent[] = [];
  phase: Phase = 'boot';
  private phaseStart = 0;

  constructor(private t0: number) {
    this.phaseStart = t0;
  }

  setPhase(phase: Phase, now: number): void {
    this.phase = phase;
    this.phaseStart = now;
  }

  push(now: number, event: { type: string; actor?: Actor } & Record<string, unknown>): void {
    const actor = event.actor ?? 'system';
    this.events.push({
      ...event,
      type: event.type,
      actor,
      phase: this.phase,
      tAbsMs: Math.round(now - this.t0),
      tMs: Math.round(now - this.phaseStart),
    });
  }
}

export function buildSummary(events: StudyEvent[], extra: Partial<SummaryNumbers> & Pick<SummaryNumbers, 'tutok' | 'tutorialMs' | 'storeMs' | 'storeStartedAt' | 'storeEndedAt' | 'trackingLostMs' | 'handLostMs' | 'clipsSaved'>): SummaryNumbers {
  const storeGestures = events.filter((event) => event.type === 'gesture' && event.actor === 'participant' && event.phase === 'store');
  const effects = events.filter((event) => event.type === 'effect');
  const delays = events.filter((event) => (event.type === 'action' || event.type === 'effect') && event.actor === 'participant' && typeof event.delayMs === 'number');
  const mean = delays.length ? delays.reduce((sum, event) => sum + Number(event.delayMs), 0) / delays.length : 0;
  const tried = new Set(
    events
      .filter((event) => event.type === 'action' && event.action === 'tryon' && typeof event.itemId === 'string')
      .map((event) => String(event.itemId)),
  );
  const storeMs = extra.storeMs;
  const trackingLostPct = storeMs > 0 ? Math.round((1000 * extra.trackingLostMs) / storeMs) / 10 : 0;
  return {
    tutok: extra.tutok,
    tutorialMs: extra.tutorialMs,
    storeMs,
    storeStartedAt: extra.storeStartedAt,
    storeEndedAt: extra.storeEndedAt,
    trackingLostMs: extra.trackingLostMs,
    trackingLostPct,
    handLostMs: extra.handLostMs,
    gesturesN: storeGestures.length,
    effectsN: effects.length,
    jointEffectsN: effects.filter((event) => event.source === 'joint').length,
    twoStepEffectsN: effects.filter((event) => event.source === 'two_step').length,
    clipsSaved: extra.clipsSaved,
    clipsMarked: events.filter((event) => event.type === 'clip_mark').length,
    emojiSent: events.filter((event) => event.type === 'emoji' && event.actor === 'participant').length,
    partnerActionsN: events.filter((event) => event.type === 'partner_action').length,
    meanDelayMsApplied: Math.round(mean * 10) / 10,
    inconsistentN: events.filter((event) => (event.type === 'action' || event.type === 'effect') && event.consistent === false).length,
    itemsTriedN: tried.size,
  };
}

export function slimLog(root: Record<string, unknown>, events: StudyEvent[]): Record<string, unknown> {
  return {
    ...root,
    events: events
      .filter((event) => event.type !== 'tracking_sample')
      .map((event) => {
        const copy = { ...event };
        if (typeof copy.x === 'number') copy.x = Math.round(copy.x * 1000) / 1000;
        if (typeof copy.y === 'number') copy.y = Math.round(copy.y * 1000) / 1000;
        return copy;
      }),
  };
}
