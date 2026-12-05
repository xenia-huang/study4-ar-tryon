import type { GestureName, GestureThresholds } from '../types';

export interface NormPoint {
  x: number;
  y: number;
}

export interface HandInput {
  landmarks: NormPoint[];
  handedness: 'Left' | 'Right' | 'Unknown';
}

export interface FacePoints {
  nose: NormPoint;
  /** Top of the forehead (face landmark 10). A raised hand must be above it. */
  top?: NormPoint;
  chin: NormPoint;
}

export interface RecognizedGesture {
  gesture: GestureName;
  hand: 'left' | 'right' | 'both';
  /** Mirrored display coordinates, 0–1. */
  x: number;
  y: number;
  direction?: 'next' | 'prev';
}

interface PinchState {
  since: number | null;
  armed: boolean;
}

interface SwipeSample {
  t: number;
  x: number;
  y: number;
  hand: number;
}

const WRIST = 0;
const THUMB = 4;
const INDEX = 8;

export class GestureRecognizer {
  private pinches: PinchState[] = [];
  private samples: SwipeSample[] = [];
  private swipeLockedUntil = 0;
  private raiseSince: number | null = null;
  private raiseKind: 'one_hand' | 'two_hands' | null = null;
  private latched: GestureName | null = null;
  private raiseFiredAt = -Infinity;

  reset(): void {
    this.pinches = [];
    this.samples = [];
    this.swipeLockedUntil = 0;
    this.raiseSince = null;
    this.raiseKind = null;
    this.latched = null;
    this.raiseFiredAt = -Infinity;
  }

  update(args: {
    now: number;
    hands: HandInput[];
    face: FacePoints | null;
    thresholds: GestureThresholds;
  }): RecognizedGesture[] {
    const out: RecognizedGesture[] = [];
    const raised = this.updateRaise(args.now, args.hands, args.face, args.thresholds);
    if (raised) out.push(raised);
    if (!raised) {
      const pinch = this.updatePinch(args.now, args.hands, args.thresholds);
      if (pinch) out.push(pinch);
      const swipe = args.thresholds.swipeEnabled === false ? null : this.updateSwipe(args.now, args.hands, args.thresholds);
      if (swipe) out.push(swipe);
    }
    return out;
  }

  private updateRaise(
    now: number,
    hands: HandInput[],
    face: FacePoints | null,
    thresholds: GestureThresholds,
  ): RecognizedGesture | null {
    if (!face || hands.length < 1) {
      this.raiseSince = null;
      this.raiseKind = null;
      this.latched = this.latched === 'one_hand' || this.latched === 'two_hands' ? null : this.latched;
      return null;
    }
    // A raised hand: the wrist is above the top of the forehead and the fingers point up.
    const line = (face.top?.y ?? face.nose.y) - thresholds.raiseMargin;
    const wrists = hands.map((hand) => ({
      hand,
      y: hand.landmarks[WRIST]?.y ?? 1,
      up: (hand.landmarks[12]?.y ?? 1) < (hand.landmarks[WRIST]?.y ?? 0),
      pinched: this.distance(hand) < thresholds.pinchReleaseFrac,
    }));
    const above = wrists.filter((item) => item.y < line && item.up);
    const two = above.length >= 2 && wrists.every((item) => item.y < line && item.up && !item.pinched);
    // One hand: exactly one hand raised, and the other hand absent or down below the chin
    // (a second hand still on its way up means both hands are being raised).
    const others = wrists.filter((item) => !above.includes(item));
    const one = above.length === 1 && !above[0].pinched && others.every((item) => item.y > face.chin.y);
    const kind: 'one_hand' | 'two_hands' | null = two ? 'two_hands' : one ? 'one_hand' : null;
    if (!kind) {
      this.raiseSince = null;
      this.raiseKind = null;
      if (this.latched === 'one_hand' || this.latched === 'two_hands') this.latched = null;
      return null;
    }
    if (this.raiseKind !== kind) {
      this.raiseKind = kind;
      this.raiseSince = now;
      // raiseHoldMs 0: fire on the first frame the hand is up.
      if (thresholds.raiseHoldMs > 0) return null;
    }
    if (this.latched === kind) return null;
    if (this.raiseSince == null) this.raiseSince = now;
    const hold = kind === 'one_hand' ? Math.max(thresholds.raiseHoldMs, thresholds.oneHandHoldMs ?? 0) : thresholds.raiseHoldMs;
    if (now - this.raiseSince < hold) return null;
    if (now - this.raiseFiredAt < (thresholds.raiseCooldownMs ?? 0)) return null;
    this.latched = kind;
    this.raiseFiredAt = now;
    const hand = kind === 'two_hands' ? 'both' : raisedSide(above[0].hand, face.nose);
    const point = kind === 'two_hands' ? wrists[0].hand.landmarks[WRIST] : above[0].hand.landmarks[WRIST];
    return {
      gesture: kind,
      hand,
      x: mirrorX(point?.x ?? 0.5),
      y: point?.y ?? 0.3,
    };
  }

  private updatePinch(now: number, hands: HandInput[], thresholds: GestureThresholds): RecognizedGesture | null {
    let fired: RecognizedGesture | null = null;
    hands.forEach((hand, index) => {
      const state = (this.pinches[index] ??= { since: null, armed: false });
      const dist = this.distance(hand);
      if (dist < thresholds.pinchMaxWidthFrac) {
        if (state.since == null) state.since = now;
        if (now - state.since >= thresholds.pinchMinHoldMs) state.armed = true;
        return;
      }
      if (dist > thresholds.pinchReleaseFrac && state.armed && !fired) {
        const a = hand.landmarks[THUMB];
        const b = hand.landmarks[INDEX];
        fired = {
          gesture: 'pinch',
          hand: screenSide(hand),
          x: mirrorX(((a?.x ?? 0.5) + (b?.x ?? 0.5)) / 2),
          y: ((a?.y ?? 0.5) + (b?.y ?? 0.5)) / 2,
        };
      }
      state.since = null;
      state.armed = false;
    });
    if (hands.length < this.pinches.length) this.pinches.length = hands.length;
    return fired;
  }

  private updateSwipe(now: number, hands: HandInput[], thresholds: GestureThresholds): RecognizedGesture | null {
    if (now < this.swipeLockedUntil) {
      this.samples = [];
      return null;
    }
    hands.forEach((hand, index) => {
      if (this.distance(hand) < thresholds.pinchReleaseFrac) return;
      const tip = hand.landmarks[INDEX];
      if (!tip) return;
      this.samples.push({ t: now, x: mirrorX(tip.x), y: tip.y, hand: index });
    });
    this.samples = this.samples.filter((sample) => now - sample.t <= thresholds.swipeMaxMs);
    let best: { dx: number; dy: number; hand: number; x: number; y: number } | null = null;
    for (let i = 0; i < this.samples.length; i += 1) {
      for (let j = i + 1; j < this.samples.length; j += 1) {
        const a = this.samples[i];
        const b = this.samples[j];
        if (a.hand !== b.hand) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dt = b.t - a.t;
        if (dt <= 0 || dt > thresholds.swipeMaxMs) continue;
        if (Math.abs(dx) < thresholds.swipeMinWidthFrac) continue;
        if (Math.abs(dx) < Math.abs(dy) * thresholds.swipeHorizontalRatio) continue;
        if (!best || Math.abs(dx) > Math.abs(best.dx)) best = { dx, dy, hand: a.hand, x: b.x, y: b.y };
      }
    }
    if (!best) return null;
    this.samples = [];
    this.swipeLockedUntil = now + thresholds.refractoryMs;
    const hand = hands[best.hand];
    return {
      gesture: 'swipe',
      hand: hand ? screenSide(hand) : 'right',
      x: best.x,
      y: best.y,
      direction: best.dx >= 0 ? 'next' : 'prev',
    };
  }

  private distance(hand: HandInput): number {
    const a = hand.landmarks[THUMB];
    const b = hand.landmarks[INDEX];
    if (!a || !b) return 1;
    return Math.hypot(a.x - b.x, a.y - b.y);
  }
}

function mirrorX(x: number): number {
  return 1 - x;
}

/** Screen side of a raised hand, judged against the nose in the mirrored view (left = sunglasses rail side). */
function raisedSide(hand: HandInput, nose: { x: number } | undefined): 'left' | 'right' {
  const wrist = hand.landmarks[WRIST];
  if (!wrist || !nose) return screenSide(hand);
  return mirrorX(wrist.x) < mirrorX(nose.x) ? 'left' : 'right';
}

function screenSide(hand: HandInput): 'left' | 'right' {
  if (hand.handedness === 'Left') return 'left';
  if (hand.handedness === 'Right') return 'right';
  const wrist = hand.landmarks[WRIST];
  return wrist && mirrorX(wrist.x) < 0.5 ? 'left' : 'right';
}

export function makeHand(partial: Partial<Record<number, NormPoint>> & { handedness?: HandInput['handedness'] }): HandInput {
  const landmarks: NormPoint[] = Array.from({ length: 21 }, () => ({ x: 0.5, y: 0.6 }));
  for (const [key, point] of Object.entries(partial)) {
    if (key === 'handedness') continue;
    landmarks[Number(key)] = point as NormPoint;
  }
  return { landmarks, handedness: partial.handedness ?? 'Right' };
}
