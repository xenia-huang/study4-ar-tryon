import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { handNotMouseOn, stepsWithHandNotMouse, type HandNotMouseCopy } from '../../src/handNotMouse';

const copy = JSON.parse(readFileSync('config/copy.json', 'utf8')) as { consentSteps: string[]; handNotMouse: HandNotMouseCopy };
const STEP = 'Use hand gestures in front of the camera, not your mouse.';

describe('hand-not-mouse start step', () => {
  it('is on for IH, IL, JH-EN and JL (JH bilingual unchanged)', () => {
    for (const code of ['IH', 'il', 'JH-EN', 'jl', 'JL-ZH']) expect(handNotMouseOn(copy.handNotMouse, [code])).toBe(true);
    for (const code of ['JH', '']) expect(handNotMouseOn(copy.handNotMouse, [code])).toBe(false);
  });

  it('goes in as step 3 and leaves the other steps as they were; JH unchanged', () => {
    for (const code of ['IH', 'IL', 'JH-EN', 'JL']) {
      const steps = stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, [code]);
      expect(steps).toHaveLength(copy.consentSteps.length + 1);
      expect(steps[2]).toBe(STEP);
      expect(steps.filter((step) => step !== STEP)).toEqual(copy.consentSteps);
    }
    expect(stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, ['JH'])).toEqual(copy.consentSteps);
  });

  it('solo and duo entry pages both show it once', () => {
    for (const groups of [['IH', 'IL'], ['JH-EN', 'JL']]) {
      expect(stepsWithHandNotMouse(copy.consentSteps, copy.handNotMouse, groups).filter((s) => s === STEP)).toHaveLength(1);
    }
  });

  it('puts the step last when insertAt is missing or out of range, and never twice', () => {
    expect(stepsWithHandNotMouse(['a', 'b'], { conds: ['IH'], step: 's' }, ['IH'])).toEqual(['a', 'b', 's']);
    expect(stepsWithHandNotMouse(['a', 'b'], { conds: ['IH'], step: 's', insertAt: 9 }, ['IH'])).toEqual(['a', 'b', 's']);
    expect(stepsWithHandNotMouse(['a', 's'], { conds: ['IH'], step: 's', insertAt: 0 }, ['IH'])).toEqual(['a', 's']);
    expect(stepsWithHandNotMouse(['a'], undefined, ['IH'])).toEqual(['a']);
  });
});
