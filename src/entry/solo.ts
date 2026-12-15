import '../styles.css';
import { evaluateGate, readEnv } from '../gate';
import { assetUrl, sha256Hex } from '../util';
import { askAssign, checkTypedId, studyPageUrl, type AssignAnswer } from './soloEntry';

/**
 * One link for both solo conditions (IH, IL). It checks the Connect ID with the receiver, which refuses
 * an ID that was already used and picks the group with fewer completed participants, then opens that
 * group's page with the Connect ID filled in. The person always types the ID; an ID in the link is not
 * used.
 */

const root = document.querySelector<HTMLElement>('#app');
const STORE_KEY = 'study4.soloEntry';

interface SessionConfig {
  accessKeySha256?: string;
  sheetsEndpoint?: string;
  soloEntryEndpoint?: string;
}

function card(html: string): void {
  if (root) root.innerHTML = `<div class="entry-page"><section class="card">${html}</section></div>`;
}

function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

function message(title: string, text: string): void {
  card(`<h1>${esc(title)}</h1><p>${esc(text)}</p>`);
}

const GATE_TEXT = {
  mobile: 'This study runs on a laptop or desktop with a webcam. Phones and tablets cannot continue.',
  browser: 'Open this study in Google Chrome or Microsoft Edge on a laptop or desktop.',
  insecure: 'This page needs a secure connection (HTTPS) before it can use the camera.',
} as const;

async function boot(): Promise<void> {
  if (!root) return;
  const href = window.location.href;
  let session: SessionConfig;
  try {
    const response = await fetch(assetUrl('config/session.json'), { cache: 'no-store' });
    if (!response.ok) throw new Error(String(response.status));
    session = (await response.json()) as SessionConfig;
  } catch {
    message('Something went wrong', 'The study could not be loaded. Please reload this page.');
    return;
  }
  const needKey = session.accessKeySha256 ?? '';
  if (needKey && (await sha256Hex(new URL(href).searchParams.get('k') ?? '')) !== needKey) {
    message('This link is not valid', 'Please open the study from the link in CloudResearch.');
    return;
  }
  // Check the device before handing out a place, so a phone does not use one up.
  const gate = evaluateGate(readEnv());
  if (!gate.ok) {
    message('Please switch devices', GATE_TEXT[gate.reason]);
    return;
  }
  const endpoint = (session.soloEntryEndpoint || session.sheetsEndpoint || '').trim();
  if (!endpoint) {
    message('Something went wrong', 'The study is not set up yet. Please try again later.');
    return;
  }
  askForId(endpoint);
}

function askForId(endpoint: string): void {
  card(`<h1>Welcome</h1>
    <p>Please enter your CloudResearch Connect ID to start the study.</p>
    <form class="entry-form" data-entry-form novalidate>
      <label for="entry-id">Your Connect ID</label>
      <input id="entry-id" type="text" autocomplete="off" spellcheck="false" maxlength="64" placeholder="Connect ID">
      <p class="join-hint" data-entry-hint hidden></p>
      <div class="row"><button type="submit" class="primary">Continue</button></div>
    </form>`);
  const form = root?.querySelector<HTMLFormElement>('[data-entry-form]');
  const first = root?.querySelector<HTMLInputElement>('#entry-id');
  first?.focus();
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const check = checkTypedId(first?.value ?? '');
    if (!check.ok) {
      const note = root?.querySelector<HTMLElement>('[data-entry-hint]');
      if (note) { note.hidden = false; note.textContent = ID_PROBLEM[check.problem]; }
      first?.focus();
      return;
    }
    void start(endpoint, check.id);
  });
}

const ID_PROBLEM = {
  empty: 'Please enter your Connect ID.',
  invalid: 'A Connect ID has no spaces and none of these characters: { } % < >',
} as const;

async function start(endpoint: string, connectId: string): Promise<void> {
  // A reload of this page after a place was given goes straight to the same page.
  const kept = readKept();
  if (kept && kept.id === connectId) {
    go(connectId, kept.cond);
    return;
  }
  card('<h1>Starting the study…</h1><p>Please wait a moment.</p>');
  let answer: AssignAnswer = await askAssign(endpoint, connectId);
  // When many people start at once the receiver answers them one by one, so a call can time out.
  // Try again a few times, a little apart; a place given to a call that timed out comes back as the same group.
  for (let attempt = 2; answer.kind === 'error' && attempt <= ASSIGN_ATTEMPTS; attempt++) {
    card('<h1>Starting the study…</h1><p>Many people are starting right now. Please keep this page open. This can take up to a minute.</p>');
    await wait(1500 + Math.random() * 2500);
    answer = await askAssign(endpoint, connectId);
  }
  if (answer.kind === 'go') {
    keep(connectId, answer.cond);
    go(connectId, answer.cond);
  } else if (answer.kind === 'used') {
    message('You have already taken part', 'Our records show this Connect ID has already started this study, so it cannot be taken again. Thank you for your interest.');
  } else if (answer.kind === 'full') {
    message('This study is full', 'All places have been filled. Thank you for your interest.');
  } else {
    card(`<h1>We could not start the study</h1>
      <p>Please check your internet connection and try again.</p>
      <div class="row"><button type="button" class="primary" data-entry-retry>Try again</button></div>`);
    root?.querySelector('[data-entry-retry]')?.addEventListener('click', () => void start(endpoint, connectId));
  }
}

const ASSIGN_ATTEMPTS = 4;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function go(connectId: string, cond: 'IH' | 'IL'): void {
  // replace(): the Back button does not come back to this page.
  window.location.replace(studyPageUrl(window.location.href, cond, connectId));
}

function readKept(): { id: string; cond: 'IH' | 'IL' } | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(STORE_KEY) ?? 'null') as { id?: string; cond?: string } | null;
    if (parsed && typeof parsed.id === 'string' && (parsed.cond === 'IH' || parsed.cond === 'IL')) return { id: parsed.id, cond: parsed.cond };
  } catch { /* nothing kept */ }
  return null;
}

function keep(id: string, cond: 'IH' | 'IL'): void {
  try { sessionStorage.setItem(STORE_KEY, JSON.stringify({ id, cond })); } catch { /* not kept */ }
}

void boot();
