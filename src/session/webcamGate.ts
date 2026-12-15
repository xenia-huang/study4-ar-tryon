export type WebcamStatus = 'looking' | 'holding' | 'detected' | 'fallback';

export interface WebcamGate {
  passed: boolean;
  fallback: boolean;
  stableSince: number | null;
  gapSince: number | null;
}

export function freshWebcamGate(): WebcamGate {
  return { passed: false, fallback: false, stableSince: null, gapSince: null };
}

/**
 * Continue stays off until a face has been visible for stableMs. With a fallbackMs (researcher
 * test runs only), Continue also opens fallbackMs from the start of the check; null means never. A brief drop (under gapMs) does not reset the run.
 * Once Continue is allowed, a later drop does not take it away.
 */
export function advanceWebcamGate(
  gate: WebcamGate,
  faceOk: boolean,
  now: number,
  startedAt: number,
  stableMs: number,
  fallbackMs: number | null,
  gapMs: number,
): { gate: WebcamGate; status: WebcamStatus } {
  let { passed, fallback, stableSince, gapSince } = gate;
  if (!passed && fallbackMs != null && now - startedAt >= fallbackMs) {
    passed = true;
    fallback = true;
  }
  if (faceOk) {
    gapSince = null;
    if (stableSince == null) stableSince = now;
    if (now - stableSince >= stableMs) {
      passed = true;
      fallback = false;
    }
  } else if (!passed && stableSince != null) {
    if (gapSince == null) gapSince = now;
    if (now - gapSince >= gapMs) {
      stableSince = null;
      gapSince = null;
    }
  }
  const next = { passed, fallback, stableSince, gapSince };
  const holding = faceOk || (gapSince != null && now - gapSince < gapMs);
  const status: WebcamStatus = passed && fallback ? 'fallback' : passed ? 'detected' : holding ? 'holding' : 'looking';
  return { gate: next, status };
}
