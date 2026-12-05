import { sanitizeRoom } from '../partner/protocol';
import type { BlockReason, Inbound, SessionStatus } from '../types';
import { keyMatches } from '../util';

const PID_RE = /^[A-Za-z0-9_-]{1,64}$/;

export function isValidPid(pid: string | null | undefined): pid is string {
  return !!pid && PID_RE.test(pid);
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
    // Joint conditions use a live two-person room unless the URL asks for the scripted partner.
    partnerMode: q.get('partner') === 'scripted' ? 'scripted' : 'live',
    room: sanitizeRoom(q.get('room')),
    signal: researcher && q.get('signal') === 'local' ? 'local' : 'peerjs',
    seat: q.get('seat') === 'host' ? 'host' : q.get('seat') === 'guest' ? 'guest' : null,
    audio: q.get('audio') === 'off' ? 'off' : q.get('audio') === 'on' ? 'on' : null,
  };
}

function clamp(value: number | null, min: number, max: number): number | null {
  if (value == null) return null;
  return Math.min(max, Math.max(min, value));
}

export interface SummaryParams {
  pid: string;
  rid?: string;
  cond: string;
  status: SessionStatus;
  reason?: BlockReason;
  clips: number;
  tracklost: string;
  storems: number;
  tutok: 0 | 1;
  gestures: number;
  /** Different products tried on. */
  tried: number;
  effects: number;
  jointfx: number;
  emoji: number;
  /** Joint conditions: room code, this person's seat (host opened the room, guest joined), and the partner's pid. */
  room?: string;
  seat?: 'host' | 'guest';
  partnerpid?: string;
  /** Cart page: 1 bought, 0 bought nothing; missing if the cart page was not reached. */
  buy?: 0 | 1;
  buyqty?: number;
  buyval?: number;
  /** Bought lines as itemId:colorId:qty, comma separated (empty if nothing bought). */
  buyitems?: string;
}

/** The numbers sent back to the survey: one row per participant. The detailed event log is not sent. */
export function summarySearchParams(summary: SummaryParams): Record<string, string> {
  const out: Record<string, string> = {
    pid: summary.pid,
    cond: summary.cond,
    status: summary.status,
    tutok: String(summary.tutok),
    storems: String(summary.storems),
    tracklost: summary.tracklost,
    gestures: String(summary.gestures),
    tried: String(summary.tried),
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

/** The survey link with the summary numbers added. */
export function buildHandoffUrl(returnUrl: string, summary: SummaryParams): { url: string } {
  return { url: mergeReturnUrl(returnUrl, summarySearchParams(summary)) };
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
 * a second participant id (pid + "-b"), and no fixed seat.
 */
export function partnerShareLink(href: string, room: string): string {
  const url = new URL(href);
  const pid = url.searchParams.get('pid') ?? '';
  url.searchParams.set('room', room);
  url.searchParams.set('partner', 'live');
  url.searchParams.delete('seat');
  if (pid) url.searchParams.set('pid', /-b$/.test(pid) ? pid : `${pid.slice(0, 62)}-b`);
  return url.toString();
}
