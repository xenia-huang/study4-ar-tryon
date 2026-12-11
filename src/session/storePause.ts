/**
 * Finishing the store early opens the cart with the store paused, so the cart's Back button can
 * return to the store with the time that was left. Time spent on the cart does not count as store time.
 */
export interface StorePause {
  /** performance.now() when the store was paused. */
  at: number;
  /** Store time that was left when it was paused. */
  remainingMs: number;
}

/** Less than this left, and Back is not offered: the store would end as soon as it opened. */
export const MIN_RESUME_MS = 3000;

export function pauseStore(now: number, storeEndAt: number): StorePause {
  return { at: now, remainingMs: Math.max(0, Math.round(storeEndAt - now)) };
}

export function canReturnToStore(pause: StorePause | null, minMs = MIN_RESUME_MS): boolean {
  return !!pause && pause.remainingMs >= minMs;
}

/**
 * New store clock after Back: the store start moves later by the paused span, so store time
 * (and every store-relative time, such as clip marks and prompts) leaves out the time on the cart.
 */
export function resumeStore(pause: StorePause, now: number, storeStartedPerf: number): { storeStartedPerf: number; storeEndAt: number; pausedMs: number } {
  const pausedMs = Math.max(0, now - pause.at);
  return { storeStartedPerf: storeStartedPerf + pausedMs, storeEndAt: now + pause.remainingMs, pausedMs };
}

/** A caption shown over the tutorial video between two times, in seconds. */
export interface VideoCue {
  from: number;
  to: number;
}

export function cueActive(cues: readonly VideoCue[] | undefined, seconds: number): boolean {
  return !!cues && cues.some((cue) => seconds >= cue.from && seconds < cue.to);
}
