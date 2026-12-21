import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ENGLISH_ONLY_CONDS, ZH, bi, biDeep, biInline, biJoin, hasChinese, setEnglishOnly } from '../../src/i18n';

const read = (name: string) => JSON.parse(readFileSync(new URL(`../../config/${name}`, import.meta.url), 'utf8'));

function strings(value: unknown, skip = new Set(['gesture']), key = ''): string[] {
  if (typeof value === 'string') return skip.has(key) ? [] : [value];
  if (Array.isArray(value)) return value.flatMap((entry) => strings(entry, skip, key));
  if (value && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => strings(v, skip, k));
  return [];
}

describe('bilingual interface', () => {
  it('has Chinese for every participant-facing config string', () => {
    // handNotMouse.conds holds condition codes, not text.
    const { handNotMouse, ...rest } = read('copy.json');
    const copy = strings({ ...rest, handNotMouse: { ...handNotMouse, conds: [] } }).filter((text) => !text.startsWith('Simulation keys'));
    const prompts = read('prompts.json').prompts.flatMap((p: { text: string; jointExtra?: string }) => [p.text, p.jointExtra].filter(Boolean));
    const script = read('partner-script.json');
    const scriptPrompts = strings(script).filter((text) => text.startsWith('Your partner'));
    const catalog = read('catalog.json');
    const names = (['sunglasses', 'hats'] as const).flatMap((rail) => catalog[rail].flatMap((item: { name: string; colors: { label: string }[] }) => [item.name, ...item.colors.map((c) => c.label)]));
    const lights = read('session.json').lighting.map((l: { label: string }) => l.label);
    const missing = [...copy, ...prompts, ...scriptPrompts, ...names, ...lights].filter((text) => !ZH[text]);
    expect(missing).toEqual([]);
  });

  it('puts English first and Chinese on the next line', () => {
    expect(bi('Continue')).toBe('Continue\n繼續');
    expect(bi('no translation here')).toBe('no translation here');
  });

  it('shows English only on IH, IL, JL and JH-EN, and keeps both languages on JH', () => {
    expect([...ENGLISH_ONLY_CONDS].sort()).toEqual(['IH', 'IL', 'JH-EN', 'JL']);
    expect(ENGLISH_ONLY_CONDS.has('JH')).toBe(false);
    expect(ENGLISH_ONLY_CONDS.has('JL-ZH')).toBe(false);
    setEnglishOnly(true);
    try {
      expect(bi('Continue')).toBe('Continue');
      expect(biInline('Aviator')).toBe('Aviator');
      expect(biJoin(['Browse the rails and try items on.', 'Join your partner when prompted.'])).toBe('Browse the rails and try items on. Join your partner when prompted.');
      const copy = biDeep(read('copy.json'));
      expect(strings(copy).filter(hasChinese)).toEqual([]);
    } finally {
      setEnglishOnly(false);
    }
    expect(bi('Continue')).toBe('Continue\n繼續');
  });
});
