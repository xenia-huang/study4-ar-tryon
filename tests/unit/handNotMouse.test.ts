import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { handNotMouseOn, stepsWithHandNotMouse, type HandNotMouseCopy } from '../../src/handNotMouse';

const copy = JSON.parse(readFileSync('config/copy.json', 'utf8')) as { consentSteps: string[]; handNotMouse: HandNotMouseCopy };
const STEP = 'Use hand gestures in front of the camera, not your mouse.';

describe('hand-not-mouse start step', () => {
  it('is on for IH and IL only (JH bilingual and the duo sites unchanged)', () => {
    expect(handNotMouseOn(copy.handNotMouse, ['IH'])).toBe(true);
    expect(handNotMouseOn(copy.handNotMouse, ['il'])).toBe(true);
    for (const code of ['JH', 'JH-EN', 'JL', '']) expect(handNotMouseOn(copy.handNotMouse, [code])).toBe(false);
  });

  it('goes in as step 3 on IH/IL and leaves the other steps as they were', () => {
    const steps = stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, ['IH']);
    expect(steps).toHaveLength(copy.consentSteps.length + 1);
    expect(steps[2]).toBe(STEP);
    expect(steps.filter((step) => step !== STEP)).toEqual(copy.consentSteps);
    expect(stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, ['JH-EN'])).toEqual(copy.consentSteps);
    expect(stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, ['JH'])).toEqual(copy.consentSteps);
  });

  it('solo entry page (IH or IL) shows it; duo entry page does not until JH-EN/JL are added', () => {
    expect(stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, ['IH', 'IL'])).toContain(STEP);
    expect(stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, ['JH-EN', 'JL'])).not.toContain(STEP);
    const extended = { ...copy.handNotMouse, conds: ['IH', 'IL', 'JH-EN', 'JL'] };
    expect(stepsWithHandNotMouse(copy.consentSteps, extended, ['JH-EN', 'JL'])).toContain(STEP);
  });

  it('puts the step last when insertAt is missing or out of range, and never twice', () => {
    expect(stepsWithHandNotMouse(['a', 'b'], { conds: ['IH'], step: 's' }, ['IH'])).toEqual(['a', 'b', 's']);
    expect(stepsWithHandNotMouse(['a', 'b'], { conds: ['IH'], step: 's', insertAt: 9 }, ['IH'])).toEqual(['a', 'b', 's']);
    expect(stepsWithHandNotMouse(['a', 's'], { conds: ['IH'], step: 's', insertAt: 0 }, ['IH'])).toEqual(['a', 's']);
    expect(stepsWithHandNotMouse(['a'], undefined, ['IH'])).toEqual(['a']);
  });
});
