/**
 * Sends one session row to the Apps Script receiver and reads its answer, sending again while it is busy.
 * The receiver writes one row at a time; when many people finish together it answers { ok: false, error: 'busy' }
 * instead of making everyone wait, so the page tries again a few seconds later.
 */
export interface SendDeps {
  fetch: (url: string, init: RequestInit) => Promise<{ text(): Promise<string> }>;
  sleep: (ms: number) => Promise<void>;
  random: () => number;
}

export const SEND_ATTEMPTS = 10;

/** Wait before attempt n + 1: about 2 s, 3.5 s, 5 s … with jitter so people who finished together spread out. */
export function retryDelayMs(attempt: number, random: () => number): number {
  return Math.round(500 + 1500 * attempt + random() * 2500);
}

/** True once the receiver says the row is written; false after every attempt failed. */
export async function sendRow(endpoint: string, body: string, deps: SendDeps, attempts = SEND_ATTEMPTS): Promise<boolean> {
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      // text/plain keeps this a simple request, which Apps Script answers from another site.
      const res = await deps.fetch(endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body });
      const answer = JSON.parse(await res.text()) as { ok?: unknown };
      if (answer && answer.ok === true) return true;
    } catch {
      /* Network trouble or an error page: try again. A repeat is safe, the receiver finds the row by pid. */
    }
    if (attempt < attempts) await deps.sleep(retryDelayMs(attempt, deps.random));
  }
  return false;
}
