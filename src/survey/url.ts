import { sanitizeRoom } from '../partner/protocol';
import type { BlockReason, Inbound, SessionStatus } from '../types';
import { keyMatches } from '../util';

const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidPid(pid: string | null | undefined): pid is string {
  return !!pid && PID_RE.test(pid);
}

/** A new participant code, e.g. S4K7M2QX9A: 'S4' plus 8 characters without look-alikes (0/O, 1/l/I). */
export function newParticipantCode(rand: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'S4';
  for (let i = 0; i < 8; i++) code += alphabet[Math.floor(rand() * alphabet.length)];
  return code;
}

export function parseInbound(href: string, expectedKeySha256: string, providedKeySha256 = ''): Inbound {
  const url = new URL(href);
  const q = url.searchParams;
  const key = q.get('key');
  const researcher = keyMatches(expectedKeySha256, providedKeySha256);
  const num = (name: string): number | null => {
    if (!researcher) return null;
    const raw = q.get(name);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) ? value : null;
  };
  const returnRaw = q.get('return');
  let returnUrl: string | null = null;
  if (returnRaw) {
    try {
      const parsed = new URL(returnRaw);
      if (parsed.protocol === 'https:') returnUrl = parsed.toString();
    } catch {
      returnUrl = null;
    }
  }
  return {
    pid: q.get('pid'),
    rid: q.get('rid'),
    condRaw: q.get('cond'),
    returnUrl,
    debug: q.get('debug') === '1',
    key,
    researcher,
    sim: researcher && q.get('sim') === '1',
    hud: researcher && q.get('hud') === '1',
    storeMs: clamp(num('storeMs'), 1000, 300000),
    handoffMs: clamp(num('handoffMs'), 200, 120000),
    clipsMs: clamp(num('clipsMs'), 1000, 120000),
    stableMs: clamp(num('stableMs'), 0, 10000),
    faceFallback: researcher && q.get('facecheck') === 'skip',
    // Joint conditions use a live two-person room unless the URL asks for the scripted partner.
    partnerMode: q.get('partner') === 'scripted' ? 'scripted' : 'live',
    room: sanitizeRoom(q.get('room')),
    signal: researcher && q.get('signal') === 'local' ? 'local' : 'peerjs',
    seat: q.get('seat') === 'host' ? 'host' : q.get('seat') === 'guest' ? 'guest' : null,
    audio: q.get('audio') === 'off' ? 'off' : q.get('audio') === 'on' ? 'on' : null,
    entry: q.get('entry') === '1',
    goCamera: q.get('go') === 'camera',
  };
}

function clamp(value: number | null, min: number, max: number): number | null {
  if (value == null) return null;
  return Math.min(max, Math.max(min, value));
}

export interface SummaryParams {
  pid: string;
  /** 1 = individual, 2 = joint. */
  mode: 1 | 2;
  /** 1 = standard, 0 = variant. */
  psc: 0 | 1;
  rid?: string;
  cond: string;
  status: SessionStatus;
  reason?: BlockReason;
  /** The participant's Prolific ID, typed on the first page. */
  connectid?: string;
  /** Last page reached (for sessions that did not finish), e.g. "store 商店". */
  laststep?: string;
  clips: number;
  /** Seconds the face was not tracked while in the store. */
  tracklost: string;
  /** Seconds in the store (whole seconds). */
  storesec: number;
  /** Times the tutorial video was replayed. */
  replays?: number;
  tutok: 0 | 1;
  gestures: number;
  /** Different products tried on. */
  tried: number;
  /** Times sunglasses / a hat went on, and color changes of each; light changes. */
  glasstry?: number;
  glasscolor?: number;
  hattry?: number;
  hatcolor?: number;
  light?: number;
  effects: number;
  jointfx: number;
  emoji: number;
  /** Joint conditions: room code, this person's seat (host opened the room, guest joined), and the partner's pid. */
  room?: string;
  seat?: 'host' | 'guest';
  partnerpid?: string;
  /**
   * Two-person rooms from the shared duo link: H for the person from Prolific (host), G for the friend they
   * invited (guest). Added to the Session reference (e.g. JL-P-7KQ2-G); not a Sheet column.
   */
  pair?: 'H' | 'G';
  /** Cart page: 1 bought, 0 bought nothing; missing if the cart page was not reached. */
  buy?: 0 | 1;
  buyqty?: number;
  /** Cart total in the currency the participant saw: US$ on IH, IL, JH-EN and JL; NT$ on JH. */
  buyval?: number;
  /** Bought lines as itemId:colorId:qty, comma separated (empty if nothing bought). */
  buyitems?: string;
}

/** The numbers sent back to the survey: one row per participant. The detailed event log is not sent. */
export function summarySearchParams(summary: SummaryParams): Record<string, string> {
  const out: Record<string, string> = {
    pid: summary.pid,
    mode: String(summary.mode),
    psc: String(summary.psc),
    cond: summary.cond,
    status: summary.status,
    tutok: String(summary.tutok),
    replays: String(summary.replays ?? 0),
    storesec: String(summary.storesec),
    tracklost: summary.tracklost,
    gestures: String(summary.gestures),
    tried: String(summary.tried),
    glasstry: String(summary.glasstry ?? 0),
    glasscolor: String(summary.glasscolor ?? 0),
    hattry: String(summary.hattry ?? 0),
    hatcolor: String(summary.hatcolor ?? 0),
    light: String(summary.light ?? 0),
    effects: String(summary.effects),
    jointfx: String(summary.jointfx),
    emoji: String(summary.emoji),
    clips: String(summary.clips),
  };
  if (summary.room) out.room = summary.room;
  if (summary.seat) out.seat = summary.seat;
  if (summary.partnerpid) out.partnerpid = summary.partnerpid;
  if (summary.buy !== undefined) {
    out.buy = String(summary.buy);
    out.buyqty = String(summary.buyqty ?? 0);
    out.buyval = String(summary.buyval ?? 0);
    out.buyitems = summary.buyitems ?? '';
  }
  if (summary.rid) out.rid = summary.rid;
  if (summary.reason && summary.status !== 'complete') out.reason = summary.reason;
  return out;
}

export function mergeReturnUrl(returnUrl: string, params: Record<string, string>): string {
  const url = new URL(returnUrl);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return url.toString();
}

const PID_SLOT = /^\{?pid\}?$/i;
const COND_SLOT = /^\{?cond\}?$/i;
const CONNECT_SLOT = /^\{?connect_?id\}?$/i;
/** COND-PID in one answer: the group and the participant code together (e.g. IH-P-7KQ2). */
const COND_PID_SLOT = /^\{?cond\}?-\{?pid\}?$/i;
/** The Prolific ID for the invited friend only (they enter the host's); left out for everyone else. */
const GUEST_CONNECT_SLOT = /^\{?guest[-_]?connect_?id\}?$/i;

/** True for a Google Forms link (docs.google.com/forms or forms.gle). */
export function isGoogleForm(href: string): boolean {
  try {
    const url = new URL(href);
    return (url.hostname === 'docs.google.com' && url.pathname.startsWith('/forms/')) || url.hostname === 'forms.gle';
  } catch {
    return false;
  }
}

/**
 * Puts the participant code into a pre-filled survey link: every query value written as PID or {pid}
 * (for a Google Form, the answer typed in "Get pre-filled link") becomes the code, COND or {cond} the condition,
 * and COND-PID both, as group then code (then -H or -G in a two-person room from the duo link).
 * GUEST-CONNECTID becomes the Prolific ID for the invited friend (pair G) and is left out for everyone else.
 */
export function fillSurveySlots(href: string, pid: string, cond?: string, connectId?: string, pair?: 'H' | 'G'): string {
  const url = new URL(href);
  for (const [key, value] of [...url.searchParams.entries()]) {
    if (GUEST_CONNECT_SLOT.test(value.trim())) {
      if (pair === 'G' && connectId) url.searchParams.set(key, connectId);
      else url.searchParams.delete(key);
    } else if (PID_SLOT.test(value.trim())) url.searchParams.set(key, pid);
    else if (cond && COND_PID_SLOT.test(value.trim())) url.searchParams.set(key, `${cond}-${pid}${pair ? `-${pair}` : ''}`);
    else if (cond && COND_SLOT.test(value.trim())) url.searchParams.set(key, cond);
    else if (connectId && CONNECT_SLOT.test(value.trim())) url.searchParams.set(key, connectId);
  }
  return url.toString();
}

/** The survey link with the participant code filled in; other surveys also get the summary numbers. */
export function buildHandoffUrl(returnUrl: string, summary: SummaryParams): { url: string } {
  // The English joint site keeps its own code in the survey (JH-EN), so its answers are not mixed with JH.
  const cond = summary.cond === 'JH-EN' ? 'JH-EN' : `${summary.mode === 1 ? 'I' : 'J'}${summary.psc === 1 ? 'H' : 'L'}`;
  const filled = fillSurveySlots(returnUrl, summary.pid, cond, summary.connectid, summary.pair);
  // Google Forms ignore extra fields, so only the pre-filled answers go along (a shorter, cleaner link).
  if (isGoogleForm(filled)) return { url: filled };
  return { url: mergeReturnUrl(filled, summarySearchParams(summary)) };
}

export function postMessageTarget(returnUrl: string | null): string {
  if (!returnUrl) return '*';
  try {
    return new URL(returnUrl).origin;
  } catch {
    return '*';
  }
}

/**
 * Link the first participant sends to their partner: same condition, room and return URL,
 * no participant id (the partner gets a code of their own when the page opens), and no fixed seat.
 * The host's Prolific ID goes along as hostid: on the shared duo link the friend has no Prolific ID and uses the host's.
 */
export function partnerShareLink(href: string, room: string): string {
  const url = new URL(href);
  const q = url.searchParams;
  const hostId = (q.get('participantId') || q.get('connectid') || q.get('workerId') || q.get('PROLIFIC_PID') || q.get('hostid') || '').trim();
  url.searchParams.set('room', room);
  url.searchParams.set('partner', 'live');
  url.searchParams.delete('seat');
  url.searchParams.delete('pid');
  // The friend's page must not look like the host's own page, so the ID travels as hostid, not participantId.
  // Prolific's own parameters (PROLIFIC_PID, STUDY_ID, SESSION_ID) belong to the host's submission and are dropped.
  for (const name of ['participantId', 'connectid', 'workerId', 'go', 'hostid', 'PROLIFIC_PID', 'STUDY_ID', 'SESSION_ID']) url.searchParams.delete(name);
  if (hostId && !/^\{.*\}$|%|\s/.test(hostId)) url.searchParams.set('hostid', hostId.slice(0, 64));
  return url.toString();
}
