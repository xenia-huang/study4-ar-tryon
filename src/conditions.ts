import type { ConditionPlan, PscProfileId } from './types';

const ALIAS: Record<string, string> = {
  '1': 'JH',
  JH: 'JH',
  // Joint, standard, English only (text and tutorial video). Its own Sheet; JH keeps the bilingual site.
  'JH-EN': 'JH-EN',
  JHEN: 'JH-EN',
  '2': 'JL',
  JL: 'JL',
  // Joint, variant profile like JL, bilingual (English + Traditional Chinese, NT$, the JH survey). Its own Sheet; JL stays English.
  'JL-ZH': 'JL-ZH',
  JLZH: 'JL-ZH',
  '3': 'IH',
  IH: 'IH',
  '4': 'IL',
  IL: 'IL',
  A: 'PA',
  PA: 'PA',
  B: 'PB',
  PB: 'PB',
  C: 'PC',
  PC: 'PC',
  D: 'PD',
  PD: 'PD',
  WH: 'WH',
  WL: 'WL',
  PJSMOKE: 'PJSMOKE',
};

/** Codes this build will not run, because their only purpose is a variant or replay pretest. */
const PSC_DISABLED = new Set(['PB', 'PC', 'PD']);

/** Codes that use the variant profile. */
const LOW_CODES = new Set(['JL', 'JL-ZH', 'IL', 'WL']);

/** True for a code that uses the variant profile (canonical form). */
export function isLowCond(code: string | null | undefined): boolean {
  return LOW_CODES.has(code ?? '');
}

export function canonicalizeCond(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const key = raw.trim().toUpperCase();
  return ALIAS[key] ?? null;
}

export function planCondition(raw: string | null | undefined, lowProfile: PscProfileId, lowProfileJoint: PscProfileId = lowProfile): ConditionPlan {
  const code = canonicalizeCond(raw);
  if (!code) {
    return { code: '', participation: 'individual', assignedProfile: 'A', runnable: false, block: 'bad_cond' };
  }
  if (PSC_DISABLED.has(code)) {
    return { code, participation: 'individual', assignedProfile: code.slice(1) as PscProfileId, runnable: false, block: 'psc_disabled' };
  }
  const joint = code === 'JH' || code === 'JH-EN' || code === 'JL' || code === 'JL-ZH' || code === 'PJSMOKE';
  const watch = code === 'WH' || code === 'WL';
  const participation = joint ? 'joint' : watch ? 'watch' : 'individual';
  const low = isLowCond(code);
  return {
    code,
    participation,
    assignedProfile: low ? (joint ? lowProfileJoint : lowProfile) : 'A',
    runnable: true,
    block: null,
  };
}
