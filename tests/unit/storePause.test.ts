import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ZH } from '../../src/i18n';
import { canReturnToStore, cueActive, MIN_RESUME_MS, pauseStore, resumeStore } from '../../src/session/storePause';

describe('End experience, then Back from the cart', () => {
  it('pauses with the store time that was left', () => {
    expect(pauseStore(10_000, 190_000)).toEqual({ at: 10_000, remainingMs: 180_000 });
    expect(pauseStore(10_000, 9_000).remainingMs).toBe(0);
  });

  it('offers Back only after an early finish with time left', () => {
    expect(canReturnToStore(null)).toBe(false);
    expect(canReturnToStore({ at: 0, remainingMs: 0 })).toBe(false);
    expect(canReturnToStore({ at: 0, remainingMs: MIN_RESUME_MS - 1 })).toBe(false);
    expect(canReturnToStore({ at: 0, remainingMs: MIN_RESUME_MS })).toBe(true);
  });

  it('leaves the time on the cart out of the store clock', () => {
    // Store opened at 1 000 with 5 minutes; End at 61 000 (1 minute in); Back at 91 000 (30 s on the cart).
    const pause = pauseStore(61_000, 301_000);
    const resumed = resumeStore(pause, 91_000, 1_000);
    expect(resumed.pausedMs).toBe(30_000);
    expect(resumed.storeEndAt).toBe(91_000 + 240_000);
    // Store time at the moment of Back is still 1 minute.
    expect(91_000 - resumed.storeStartedPerf).toBe(60_000);
    // Running out the rest gives exactly 5 minutes of store time.
    expect(resumed.storeEndAt - resumed.storeStartedPerf).toBe(300_000);
  });
});

describe('hold-for-1-second caption on the tutorial videos', () => {
  const session = JSON.parse(readFileSync(new URL('../../config/session.json', import.meta.url), 'utf8'));

  it('shows only during the raise-a-hand color scene of the joint video', () => {
    // The individual video has the cue burned in, so the site adds none on top of it.
    expect(session.tutorialHoldCue.individual).toBeUndefined();
    expect(cueActive(session.tutorialHoldCue.individual, 15)).toBe(false);
    // So does the English joint video (JH-EN).
    expect(session.tutorialHoldCue.jointEn).toBeUndefined();
    expect(session.tutorialVideoJointEn).toBe('assets/tutorial/gesture_tutorial_joint_en.mp4');
    expect(session.tutorialVideoJoint).toBe('assets/tutorial/gesture_tutorial_joint.mp4');
    const joint = session.tutorialHoldCue.joint;
    expect(cueActive(joint, 14)).toBe(false);
    expect(cueActive(joint, 18)).toBe(true);
    expect(cueActive(joint, 23)).toBe(false);
    expect(cueActive(undefined, 15)).toBe(false);
  });

  it('is at least as long as the one-hand raise really needs', () => {
    const gestures = JSON.parse(readFileSync(new URL('../../config/gestures.json', import.meta.url), 'utf8'));
    expect(Math.max(gestures.raiseHoldMs, gestures.oneHandHoldMs ?? 0)).toBeLessThanOrEqual(1000);
  });
});

describe('new buttons and dialog are bilingual', () => {
  it('has Chinese for every new string', () => {
    for (const text of ['End the experience?', 'You will go to the shopping cart.', 'Cancel', 'Yes, end', 'Back to the store', 'Hold your hand up for 1 second']) {
      expect(ZH[text], text).toBeTruthy();
    }
  });
});
