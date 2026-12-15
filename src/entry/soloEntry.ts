/**
 * Pure helpers for the one solo link (solo.html): read the Connect ID from the link, ask the receiver
 * which solo group to use, and build the address of that group's page.
 */

export const SOLO_GROUPS = ['IH', 'IL'] as const;
export type SoloGroup = (typeof SOLO_GROUPS)[number];

/** Link parameters that can carry the Connect ID (CloudResearch Connect uses participantId). */
const ID_PARAMS = ['participantId', 'connectid', 'workerId'];

/** The Connect ID from the link, or '' when there is none or it is an unfilled placeholder like {%PARTICIPANT_ID%}. */
export function connectIdFromLink(href: string): string {
  const q = new URL(href).searchParams;
  for (const name of ID_PARAMS) {
    const value = cleanConnectId(q.get(name) ?? '');
    if (value) return value;
  }
  return '';
}

/** Trimmed, at most 64 characters; '' for a placeholder or an address-encoded leftover. */
export function cleanConnectId(raw: string): string {
  const value = raw.trim();
  if (!value || /[{}%<>\s]/.test(value)) return '';
  return value.slice(0, 64);
}

export type TypedIdCheck = { ok: true; id: string } | { ok: false; problem: 'empty' | 'empty_again' | 'invalid' | 'mismatch' };

/**
 * The Connect ID typed twice on solo.html. Spaces at either end are removed; an empty box, a space or
 * one of { } % < > inside, or two different IDs are refused. Upper and lower case count as the same ID,
 * as in the receiver's check for an ID that was already used.
 */
export function checkTypedIds(first: string, again: string): TypedIdCheck {
  const a = first.trim();
  const b = again.trim();
  if (!a) return { ok: false, problem: 'empty' };
  const id = cleanConnectId(a);
  if (!id || a.length > 64) return { ok: false, problem: 'invalid' };
  if (!b) return { ok: false, problem: 'empty_again' };
  if (a.toLowerCase() !== b.toLowerCase()) return { ok: false, problem: 'mismatch' };
  return { ok: true, id };
}

export type AssignAnswer =
  | { kind: 'go'; cond: SoloGroup }
  | { kind: 'used' }
  | { kind: 'full' }
  | { kind: 'error'; error: string };

/** Reads the receiver's answer to ?action=assign. */
export function parseAssign(body: unknown): AssignAnswer {
  const b = (body ?? {}) as { ok?: unknown; result?: unknown; cond?: unknown; error?: unknown };
  if (b.ok !== true) return { kind: 'error', error: typeof b.error === 'string' ? b.error : 'no answer' };
  if ((b.result === 'assigned' || b.result === 'again') && (SOLO_GROUPS as readonly string[]).includes(String(b.cond))) {
    return { kind: 'go', cond: b.cond as SoloGroup };
  }
  if (b.result === 'used') return { kind: 'used' };
  if (b.result === 'full') return { kind: 'full' };
  return { kind: 'error', error: 'unexpected answer' };
}

export async function askAssign(endpoint: string, connectId: string, fetchImpl: typeof fetch = fetch, timeoutMs = 25000): Promise<AssignAnswer> {
  const url = new URL(endpoint);
  url.searchParams.set('action', 'assign');
  url.searchParams.set('id', connectId);
  url.searchParams.set('t', Date.now().toString(36));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url.toString(), { method: 'GET', cache: 'no-store', signal: controller.signal });
    if (!response.ok) return { kind: 'error', error: `HTTP ${response.status}` };
    return parseAssign(await response.json());
  } catch (error) {
    return { kind: 'error', error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The study page for the group: same folder, the link's other parameters kept (k and anything else),
 * cond set to the group and the Connect ID passed as participantId, which the study page reads.
 */
export function studyPageUrl(entryHref: string, cond: SoloGroup, connectId: string): string {
  const entry = new URL(entryHref);
  const target = new URL('./', entry);
  entry.searchParams.forEach((value, key) => {
    if (key === 'cond' || ID_PARAMS.includes(key)) return;
    target.searchParams.set(key, value);
  });
  target.searchParams.set('cond', cond);
  target.searchParams.set('participantId', connectId);
  return target.toString();
}
