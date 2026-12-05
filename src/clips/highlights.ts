/** Moments in the store that can make a highlight clip. */
export interface Moment {
  perf: number;
  kind: 'effect' | 'tryon' | 'color' | 'lighting' | 'marked';
  /** English label shown on the clip card, e.g. "Spotlight" or "Trying on Aviator". */
  label: string;
  zh: string;
  /** Something (sunglasses or a hat) was worn right after this moment. */
  worn: boolean;
  /** What the clip shows first of all: a hat, sunglasses, or an effect. */
  slot?: 'hat' | 'glasses' | 'effect';
}

export interface Highlight {
  start: number;
  end: number;
  kind: Moment['kind'];
  label: string;
  zh: string;
}

const SCORE: Record<Moment['kind'], number> = { effect: 3, marked: 2.5, tryon: 2, color: 1.5, lighting: 1 };

/**
 * Picks up to `count` clips of `lengthMs` that do not overlap.
 * Only moments with an effect, or with something worn, qualify: an empty mirror is not a highlight.
 * Higher-scoring kinds win; a repeat of a label already picked scores lower, so the clips differ.
 */
export function pickHighlights(moments: Moment[], recStart: number, recEnd: number, count = 3, lengthMs = 8000): Highlight[] {
  if (recEnd - recStart < 1000) return [];
  const usable = moments.filter((moment) => (moment.kind === 'effect' || moment.worn) && moment.perf >= recStart && moment.perf <= recEnd);
  const picked: Highlight[] = [];
  const pool = usable.map((moment) => ({ moment, window: windowFor(moment, recStart, recEnd, lengthMs) }));
  // First one clip per slot (hat, sunglasses, effect) where the session has one; then the best of the rest.
  const slots: (Moment['slot'] | null)[] = ['hat', 'glasses', 'effect'];
  for (let round = 0; picked.length < count && round < slots.length + count; round += 1) {
    const slot = round < slots.length ? slots[round] : null;
    let best: (typeof pool)[number] | null = null;
    let bestScore = -Infinity;
    for (const entry of pool) {
      if (slot && entry.moment.slot !== slot) continue;
      if (picked.some((clip) => entry.window.start < clip.end && clip.start < entry.window.end)) continue;
      const repeats = picked.filter((clip) => clip.label === entry.moment.label).length;
      const score = SCORE[entry.moment.kind] - repeats * 1.2;
      // Within a slot, the latest moment wins: the item was worn longest by then.
      if (score > bestScore || (score === bestScore && best && (slot ? entry.moment.perf > best.moment.perf : entry.moment.perf < best.moment.perf))) {
        best = entry;
        bestScore = score;
      }
    }
    if (!best) {
      if (slot) continue;
      break;
    }
    picked.push({ ...best.window, kind: best.moment.kind, label: best.moment.label, zh: best.moment.zh });
  }
  return picked.sort((a, b) => a.start - b.start);
}

/** The clip starts 2 s before the moment, so the change itself is in the clip, and is moved inside the recording. */
function windowFor(moment: Moment, recStart: number, recEnd: number, lengthMs: number): { start: number; end: number } {
  const length = Math.min(lengthMs, recEnd - recStart);
  let start = moment.perf - 2000;
  if (start + length > recEnd) start = recEnd - length;
  if (start < recStart) start = recStart;
  return { start, end: start + length };
}
