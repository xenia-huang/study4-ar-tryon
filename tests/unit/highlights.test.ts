import { describe, expect, it } from 'vitest';
import { pickHighlights, type Moment } from '../../src/clips/highlights';

const m = (perf: number, kind: Moment['kind'], label: string, worn: boolean): Moment => ({ perf, kind, label, zh: '', worn });

describe('highlight clips', () => {
  it('never picks a moment with nothing worn and no effect', () => {
    expect(pickHighlights([m(5000, 'lighting', 'Light: Warm', false), m(9000, 'marked', 'mark', false)], 0, 60000)).toEqual([]);
  });
  it('picks up to three 8-second clips that do not overlap, effects first', () => {
    const clips = pickHighlights([
      m(3000, 'tryon', 'Trying on Aviator', true),
      m(4000, 'color', 'New color: Aviator', true),
      m(20000, 'effect', 'Spotlight', true),
      m(40000, 'effect', 'Light show', false),
      m(55000, 'tryon', 'Trying on Beret', true),
    ], 0, 60000);
    expect(clips).toHaveLength(3);
    expect(clips.filter((c) => c.kind === 'effect')).toHaveLength(2);
    expect(clips.filter((c) => c.kind === 'tryon')).toHaveLength(1);
    for (const c of clips) expect(c.end - c.start).toBe(8000);
    for (let i = 1; i < clips.length; i++) expect(clips[i].start).toBeGreaterThanOrEqual(clips[i - 1].end);
  });
  it('keeps clips inside the recording', () => {
    const [clip] = pickHighlights([m(59000, 'effect', 'Spotlight', true)], 0, 60000);
    expect(clip.end).toBe(60000);
    expect(clip.start).toBe(52000);
  });
});
