import '../styles.css';
import { evaluateGate, readEnv } from '../gate';
import { assetUrl, sha256Hex } from '../util';
import { askAssign, checkTypedId, groupsOf, studyPageUrl, type AssignAnswer, type EntryGroup, type EntryKind } from './soloEntry';

/**
 * A shared link: solo.html (IH or IL) or duo.html (JH-EN or JL, plus the room the friend joins). It checks the
 * Connect ID with the receiver, which refuses an ID that was already used and picks the group with fewer
 * completed participants, then opens that group's page with the Connect ID filled in. The person always types
 * the ID; an ID in the link is not used.
 */

const root = document.querySelector<HTMLElement>('#app');
let kind: EntryKind = 'solo';
const storeKey = (): string => (kind === 'duo' ? 'study4.duoEntry' : 'study4.soloEntry');

interface SessionConfig {
  accessKeySha256?: string;
  sheetsEndpoint?: string;
  soloEntryEndpoint?: string;
  duoEntryEndpoint?: string;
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

export async function runEntry(entryKind: EntryKind): Promise<void> {
  kind = entryKind;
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
  const endpoint = (kind === 'duo' ? session.duoEntryEndpoint || '' : session.soloEntryEndpoint || session.sheetsEndpoint || '').trim();
  if (!endpoint) {
    message('Something went wrong', 'The study is not set up yet. Please try again later.');
    return;
  }
  askForId(endpoint);
}

function askForId(endpoint: string): void {
  const intro = kind === 'duo'
    ? '<p>You will do this study together with one friend. Please enter your CloudResearch Connect ID to start. On the next pages you will get a room link to send to your friend. Your friend does not need to open this page.</p>'
    : '<p>Please enter your CloudResearch Connect ID to start the study.</p>';
  card(`<h1>Welcome</h1>
    ${intro}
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
    go(connectId, kept.cond, kept.room);
    return;
  }
  card('<h1>Starting the study…</h1><p>Please wait a moment.</p>');
  let answer: AssignAnswer = await askAssign(endpoint, connectId, fetch, 40000, kind);
  // When many people start at once the receiver answers them one by one, so a call can time out.
  // Try again a few times, a little apart; a place given to a call that timed out comes back as the same group.
  for (let attempt = 2; answer.kind === 'error' && attempt <= ASSIGN_ATTEMPTS; attempt++) {
    card('<h1>Starting the study…</h1><p>Many people are starting right now. Please keep this page open. This can take up to a minute.</p>');
    await wait(1500 + Math.random() * 2500);
    answer = await askAssign(endpoint, connectId, fetch, 40000, kind);
  }
  if (answer.kind === 'go') {
    keep(connectId, answer.cond, answer.room ?? '');
    go(connectId, answer.cond, answer.room ?? '');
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

function go(connectId: string, cond: EntryGroup, room = ''): void {
  // replace(): the Back button does not come back to this page.
  window.location.replace(studyPageUrl(window.location.href, cond, connectId, room));
}

function readKept(): { id: string; cond: EntryGroup; room: string } | null {
  try {
    const parsed = JSON.parse(sessionStorage.getItem(storeKey()) ?? 'null') as { id?: string; cond?: string; room?: string } | null;
    if (parsed && typeof parsed.id === 'string' && (groupsOf(kind) as readonly string[]).includes(String(parsed.cond))) {
      const room = typeof parsed.room === 'string' ? parsed.room : '';
      if (kind === 'duo' && !room) return null;
      return { id: parsed.id, cond: parsed.cond as EntryGroup, room };
    }
  } catch { /* nothing kept */ }
  return null;
}

function keep(id: string, cond: EntryGroup, room: string): void {
  try { sessionStorage.setItem(storeKey(), JSON.stringify({ id, cond, room })); } catch { /* not kept */ }
}
