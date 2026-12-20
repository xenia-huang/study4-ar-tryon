/**
 * Pure helpers for the shared links (solo.html, duo.html): read the Prolific ID, ask the receiver which
 * group to use (and, for duo, which room), and build the address of that group's page.
 */

export const SOLO_GROUPS = ['IH', 'IL'] as const;
export type SoloGroup = (typeof SOLO_GROUPS)[number];
export const DUO_GROUPS = ['JH-EN', 'JL'] as const;
export type DuoGroup = (typeof DUO_GROUPS)[number];
export type EntryKind = 'solo' | 'duo';
export type EntryGroup = SoloGroup | DuoGroup;

export function groupsOf(kind: EntryKind): readonly EntryGroup[] {
  return kind === 'duo' ? DUO_GROUPS : SOLO_GROUPS;
}

/**
 * A group fixed by the link itself (`&only=JL`): a group of this link's kind. Everyone who opens the link goes
 * to that group, with no balancing and no receiver call; '' when the link has no `only` or names another group.
 */
export function fixedGroup(href: string, kind: EntryKind): EntryGroup | '' {
  const raw = (new URL(href).searchParams.get('only') ?? '').trim().toUpperCase();
  return (groupsOf(kind) as readonly string[]).includes(raw) ? (raw as EntryGroup) : '';
}

/** A room code as the study page accepts it (4 to 12 letters or numbers, lower case), or ''. */
export function cleanRoom(raw: unknown): string {
  const room = String(raw ?? '').trim().toLowerCase();
  return /^[a-z0-9]{4,12}$/.test(room) ? room : '';
}

/** Link parameters that can carry the Prolific ID (Prolific adds PROLIFIC_PID; older links used participantId). */
const ID_PARAMS = ['PROLIFIC_PID', 'participantId', 'connectid', 'workerId'];

/** Prolific's own link parameters: not passed on to the study page or to a friend's room link. */
export const PROLIFIC_PARAMS = ['PROLIFIC_PID', 'STUDY_ID', 'SESSION_ID'];

/** The Prolific ID from the link, or '' when there is none or it is an unfilled placeholder like {%PARTICIPANT_ID%}. */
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

export type TypedIdCheck = { ok: true; id: string } | { ok: false; problem: 'empty' | 'invalid' };

/**
 * The Prolific ID typed on solo.html. Spaces at either end are removed; an empty box, a space or one of
 * { } % < > inside, or more than 64 characters is refused.
 */
export function checkTypedId(typed: string): TypedIdCheck {
  const a = typed.trim();
  if (!a) return { ok: false, problem: 'empty' };
  const id = cleanConnectId(a);
  if (!id || a.length > 64) return { ok: false, problem: 'invalid' };
  return { ok: true, id };
}

export type AssignAnswer =
  | { kind: 'go'; cond: EntryGroup; room?: string }
  | { kind: 'used' }
  | { kind: 'full' }
  | { kind: 'error'; error: string };

/** Reads the receiver's answer to ?action=assign. A duo answer must carry a room code. */
export function parseAssign(body: unknown, kind: EntryKind = 'solo'): AssignAnswer {
  const b = (body ?? {}) as { ok?: unknown; result?: unknown; cond?: unknown; room?: unknown; error?: unknown };
  if (b.ok !== true) return { kind: 'error', error: typeof b.error === 'string' ? b.error : 'no answer' };
  if ((b.result === 'assigned' || b.result === 'again') && (groupsOf(kind) as readonly string[]).includes(String(b.cond))) {
    if (kind === 'solo') return { kind: 'go', cond: b.cond as EntryGroup };
    const room = cleanRoom(b.room);
    return room ? { kind: 'go', cond: b.cond as EntryGroup, room } : { kind: 'error', error: 'no room' };
  }
  if (b.result === 'used') return { kind: 'used' };
  if (b.result === 'full') return { kind: 'full' };
  return { kind: 'error', error: 'unexpected answer' };
}

export async function askAssign(endpoint: string, connectId: string, fetchImpl: typeof fetch = fetch, timeoutMs = 40000, kind: EntryKind = 'solo', only = ''): Promise<AssignAnswer> {
  const url = new URL(endpoint);
  url.searchParams.set('action', 'assign');
  url.searchParams.set('id', connectId);
  if (kind === 'duo') url.searchParams.set('kind', 'duo');
  if (only) url.searchParams.set('only', only);
  url.searchParams.set('t', Date.now().toString(36));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url.toString(), { method: 'GET', cache: 'no-store', signal: controller.signal });
    if (!response.ok) return { kind: 'error', error: `HTTP ${response.status}` };
    return parseAssign(await response.json(), kind);
  } catch (error) {
    return { kind: 'error', error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The study page for the group: same folder, the link's other parameters kept (k and anything else),
 * cond set to the group and the Prolific ID passed as participantId, which the study page reads.
 * duo: the room the receiver chose, as a live two-person room.
 */
export function studyPageUrl(entryHref: string, cond: EntryGroup, connectId: string, room = ''): string {
  const entry = new URL(entryHref);
  const target = new URL('./', entry);
  entry.searchParams.forEach((value, key) => {
    if (key === 'cond' || key === 'only' || key === 'room' || key === 'partner' || key === 'seat' || ID_PARAMS.includes(key) || PROLIFIC_PARAMS.includes(key)) return;
    target.searchParams.set(key, value);
  });
  target.searchParams.set('cond', cond);
  target.searchParams.set('participantId', connectId);
  if (room) {
    target.searchParams.set('room', room);
    target.searchParams.set('partner', 'live');
  }
  return target.toString();
}

/**
 * The group of a room the duo link handed out ('' when the room is not from it, or on any failure), so a
 * friend who types the room code ends up in the same group as the person who opened the room.
 */
export async function askRoomGroup(endpoint: string, room: string, fetchImpl: typeof fetch = fetch, timeoutMs = 8000): Promise<DuoGroup | ''> {
  const code = cleanRoom(room);
  if (!code) return '';
  const url = new URL(endpoint);
  url.searchParams.set('action', 'room');
  url.searchParams.set('room', code);
  url.searchParams.set('t', Date.now().toString(36));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(url.toString(), { method: 'GET', cache: 'no-store', signal: controller.signal });
    if (!response.ok) return '';
    const body = (await response.json()) as { ok?: unknown; cond?: unknown };
    return body.ok === true && (DUO_GROUPS as readonly string[]).includes(String(body.cond)) ? (body.cond as DuoGroup) : '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}
