import { describe, expect, it } from 'vitest';
import { retryDelayMs, sendRow, type SendDeps } from '../../src/session/sheetsSend';

function deps(answers: Array<string | Error>): SendDeps & { calls: number; waits: number[] } {
  const d = {
    calls: 0,
    waits: [] as number[],
    fetch: async () => {
      const next = answers[Math.min(d.calls, answers.length - 1)];
      d.calls++;
      if (next instanceof Error) throw next;
      return { text: async () => next };
    },
    sleep: async (ms: number) => { d.waits.push(ms); },
    random: () => 0.5,
  };
  return d;
}

describe('sending the session row', () => {
  it('stops at the first written answer', async () => {
    const d = deps(['{"ok":true,"row":12}']);
    expect(await sendRow('u', '{}', d)).toBe(true);
    expect(d.calls).toBe(1);
    expect(d.waits).toEqual([]);
  });

  it('sends again while the receiver is busy or errors', async () => {
    const d = deps(['{"ok":false,"error":"busy"}', '<!DOCTYPE html>', new Error('net'), '{"ok":true,"row":3}']);
    expect(await sendRow('u', '{}', d)).toBe(true);
    expect(d.calls).toBe(4);
    expect(d.waits.length).toBe(3);
  });

  it('gives up after the last attempt', async () => {
    const d = deps(['{"ok":false,"error":"busy"}']);
    expect(await sendRow('u', '{}', d, 3)).toBe(false);
    expect(d.calls).toBe(3);
    expect(d.waits.length).toBe(2);
  });

  it('spreads the retries out and keeps the total well under the three-minute save wait', () => {
    const min = Array.from({ length: 9 }, (_, i) => retryDelayMs(i + 1, () => 0)).reduce((a, b) => a + b, 0);
    const max = Array.from({ length: 9 }, (_, i) => retryDelayMs(i + 1, () => 1)).reduce((a, b) => a + b, 0);
    expect(retryDelayMs(1, () => 0)).toBe(2000);
    expect(min).toBeGreaterThan(70000);
    expect(max).toBeLessThan(100000);
  });
});
