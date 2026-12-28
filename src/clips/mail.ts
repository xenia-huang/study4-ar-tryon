/**
 * Highlight clips by email (bilingual two-person sites only, see session.clipEmail).
 * The participant ticks clips, types an email address, and the clip mailer (its own Apps Script
 * deployment, tools/clip-mailer/Code.gs) sends the ticked clips to that address.
 * The address goes only to the mailer: it is not put in the session log or the Sheet.
 */
export interface ClipEmailConfig {
  /** Sites that send clips by email instead of saving them to the computer. */
  conds: string[];
  /** Web app URL of the clip mailer deployment. Empty: off, the sites keep the download buttons. */
  endpoint: string;
  /** Length of the clips page on these sites (ms), whether or not the mailer is on. Default: session.clipsPhaseMs. */
  phaseMs?: number;
}

/** Clips page length for this site: clipEmail.phaseMs on the listed sites, else the general length. */
export function clipsPageMs(config: ClipEmailConfig | undefined, cond: string, fallback: number): number {
  if (!config?.phaseMs || !config.conds.some((code) => code.toUpperCase() === cond.toUpperCase())) return fallback;
  return config.phaseMs;
}

/** True when this site sends clips by email (listed in conds and the mailer URL is set). */
export function clipEmailOn(config: ClipEmailConfig | undefined, cond: string): boolean {
  if (!config || !config.endpoint) return false;
  return config.conds.some((code) => code.toUpperCase() === cond.toUpperCase());
}

/** One plain address: something@domain.tld, no spaces, commas or angle brackets (a single recipient). */
export function isEmail(raw: string): boolean {
  const text = raw.trim();
  return text.length <= 254 && /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"'.]{2,}$/.test(text);
}

export interface MailClip {
  name: string;
  mime: string;
  /** File bytes, base64. */
  data: string;
}

export interface MailRequest {
  action: 'clipmail';
  key: string;
  cond: string;
  pid: string;
  email: string;
  clips: MailClip[];
}

export type MailAnswer = { ok: true } | { ok: false; error: string };

/** Base64 of a blob's bytes (no data: prefix). */
export async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}

export type MailFetch = (url: string, init: RequestInit) => Promise<{ text(): Promise<string> }>;

/** Posts the clips to the mailer once and reads its answer. Network trouble or an unreadable answer is { ok: false }. */
export async function sendClipMail(endpoint: string, request: MailRequest, fetchFn: MailFetch): Promise<MailAnswer> {
  try {
    // text/plain keeps this a simple request, which Apps Script answers from another site.
    const res = await fetchFn(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(request) });
    const answer = JSON.parse(await res.text()) as { ok?: unknown; error?: unknown };
    if (answer && answer.ok === true) return { ok: true };
    return { ok: false, error: String(answer?.error ?? 'refused') };
  } catch {
    return { ok: false, error: 'network' };
  }
}
