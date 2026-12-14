/**
 * Relay (TURN) servers for the two-person rooms.
 *
 * The Apps Script receiver (`?action=turn`) asks Cloudflare for short-lived TURN credentials with the
 * TURN key stored in its Script Properties, so no key ever sits in this site. When that call fails,
 * the room still works on the same network with Google's STUN servers only.
 */
export const STUN_ONLY: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

export interface IceSetup {
  servers: RTCIceServer[];
  /** True when the list holds a TURN relay with credentials. */
  relay: boolean;
  error?: string;
}

function cleanUrls(urls: unknown): string[] {
  const list = Array.isArray(urls) ? urls : [urls];
  return list
    .filter((u): u is string => typeof u === 'string' && /^(stun|turns?):/.test(u))
    // Browsers wait out port-53 TURN addresses, which slows the whole connection down.
    .filter((u) => !/:53(\?|$)/.test(u));
}

/** Keep only well-formed STUN/TURN entries from the receiver's answer. */
export function parseIceServers(body: unknown): RTCIceServer[] {
  const raw = (body as { iceServers?: unknown } | null)?.iceServers;
  if (!Array.isArray(raw)) return [];
  const out: RTCIceServer[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as { urls?: unknown; username?: unknown; credential?: unknown };
    const urls = cleanUrls(e.urls);
    if (!urls.length) continue;
    const server: RTCIceServer = { urls };
    if (typeof e.username === 'string' && typeof e.credential === 'string') {
      server.username = e.username;
      server.credential = e.credential;
    }
    out.push(server);
  }
  return out;
}

export function hasRelay(servers: RTCIceServer[]): boolean {
  return servers.some((s) => !!s.username && ([] as string[]).concat(s.urls).some((u) => /^turns?:/.test(u)));
}

export async function loadIceServers(
  endpoint: string | undefined,
  timeoutMs = 6000,
  fetchImpl: typeof fetch = (...args) => fetch(...args),
): Promise<IceSetup> {
  if (!endpoint) return { servers: STUN_ONLY, relay: false, error: 'no endpoint' };
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = setTimeout(() => controller?.abort(), timeoutMs);
  try {
    const url = new URL(endpoint);
    url.searchParams.set('action', 'turn');
    const response = await fetchImpl(url.toString(), { signal: controller?.signal, cache: 'no-store' });
    const body = (await response.json()) as unknown;
    const servers = parseIceServers(body);
    if (!hasRelay(servers)) {
      const error = (body as { error?: unknown } | null)?.error;
      return { servers: STUN_ONLY, relay: false, error: typeof error === 'string' ? error : 'no relay in answer' };
    }
    return { servers: [...STUN_ONLY, ...servers], relay: true };
  } catch (err) {
    return { servers: STUN_ONLY, relay: false, error: err instanceof Error ? err.message : String(err) };
  } finally {
    clearTimeout(timer);
  }
}
