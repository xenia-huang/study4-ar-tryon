import '../styles.css';
import { evaluateGate, readEnv } from '../gate';
import { assetUrl, sha256Hex } from '../util';
import { randomRoom } from '../partner/protocol';
import { stepsWithHandNotMouse, type HandNotMouseCopy } from '../handNotMouse';
import { askAssign, checkTypedId, fixedGroup, groupsOf, studyPageUrl, type AssignAnswer, type EntryGroup, type EntryKind } from './soloEntry';

/**
 * A shared link: solo.html (IH or IL) or duo.html (JH-EN or JL, plus the room the friend joins). It checks the
 * Prolific ID with the receiver, which refuses an ID that was already used and picks the group with fewer
 * completed participants, then opens that group's page with the Prolific ID filled in. The person always types
 * the ID; an ID in the link is not used.
 */

const root = document.querySelector<HTMLElement>('#app');
let kind: EntryKind = 'solo';
const storeKey = (): string => (kind === 'duo' ? 'study4.duoEntry' : 'study4.soloEntry');

interface StartCopy {
  consentLead?: string;
  consentLive?: string;
  consentNext?: string;
  consentSteps?: string[];
  handNotMouse?: HandNotMouseCopy;
  allowCamera?: string;
  cameraDenied?: string;
  cameraMissing?: string;
}

let copy: StartCopy = {};
let storeName = 'the store';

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
    message('This link is not valid', 'Please open the study from the link in Prolific.');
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
  try {
    const [copyRes, brandRes] = await Promise.all([
      fetch(assetUrl('config/copy.json'), { cache: 'no-store' }),
      fetch(assetUrl('config/brand.json'), { cache: 'no-store' }),
    ]);
    if (copyRes.ok) copy = (await copyRes.json()) as StartCopy;
    if (brandRes.ok) storeName = String(((await brandRes.json()) as { name?: unknown }).name ?? '') || storeName;
  } catch { /* the page has its own fallback text */ }
  startPage(endpoint);
}

/**
 * The one start page: what the study is, the Prolific ID and Allow camera. Allow camera asks for the camera and,
 * at the same time, for a place in a group; a used ID stops here, before the camera check.
 */
function startPage(endpoint: string): void {
  const duo = kind === 'duo';
  const lead = duo
    ? copy.consentLive || 'This page uses your webcam and microphone so you can try on items with one other person. Your video and audio are sent to your partner live. They are not recorded or stored.'
    : copy.consentLead || 'This page uses your webcam so you can try on items. Tracking runs on your computer. No video is uploaded or stored on a server.';
  // The entry page does not know the group yet: show the extra step when any group this link can hand out has it.
  const steps = stepsWithHandNotMouse(copy.consentSteps ?? [], copy.handNotMouse, fixedGroup(window.location.href, kind) ? [fixedGroup(window.location.href, kind) as EntryGroup] : groupsOf(kind));
  const friend = duo
    ? '<p class="note">You will do this study together with one friend. After you allow the camera, you will get a room link. Send it to your friend. Your friend does not need a Prolific account. The link already includes your Prolific ID, so your friend only needs to open it.</p>'
    : '';
  if (!root) return;
  root.innerHTML = `<div class="entry-page"><section class="card consent wide">
      <div class="consent-main">
        <p class="brand">${esc(storeName)}</p>
        <h1>Welcome to ${esc(storeName)}</h1>
        <p>${esc(lead)}</p>
        ${steps.length ? `<p class="consent-next">${esc(copy.consentNext || 'What will happen:')}</p>
        <ol class="consent-steps">${steps.map((step) => `<li>${esc(step)}</li>`).join('')}</ol>` : ''}
      </div>
      <form class="consent-side" data-entry-form novalidate>
        <div class="connect-id">
          <label for="entry-id">Your Prolific ID</label>
          <input id="entry-id" type="text" autocomplete="off" spellcheck="false" maxlength="64" placeholder="Prolific ID">
          <p class="join-hint" data-entry-hint hidden></p>
        </div>
        ${friend}
        <p class="loading-line" data-entry-wait hidden></p>
        <div class="row"><button type="submit" class="primary" data-entry-allow>${esc(copy.allowCamera || 'Allow camera')}</button></div>
      </form>
    </section></div>`;
  const form = root.querySelector<HTMLFormElement>('[data-entry-form]');
  const first = root.querySelector<HTMLInputElement>('#entry-id');
  first?.focus();
  form?.addEventListener('submit', (event) => {
    event.preventDefault();
    const check = checkTypedId(first?.value ?? '');
    if (!check.ok) {
      hint(ID_PROBLEM[check.problem]);
      first?.focus();
      return;
    }
    hint('');
    void start(endpoint, check.id);
  });
}

function hint(text: string): void {
  const note = root?.querySelector<HTMLElement>('[data-entry-hint]');
  if (!note) return;
  note.hidden = !text;
  note.textContent = text;
}

function busy(text: string): void {
  const wait = root?.querySelector<HTMLElement>('[data-entry-wait]');
  const button = root?.querySelector<HTMLButtonElement>('[data-entry-allow]');
  const input = root?.querySelector<HTMLInputElement>('#entry-id');
  if (wait) { wait.hidden = !text; wait.textContent = text; }
  if (button) button.disabled = !!text;
  if (input) input.disabled = !!text;
}

/** Asks for the camera (and the microphone for two people). The study page asks again; this only opens the browser's question here. */
async function askCamera(): Promise<'ok' | 'denied' | 'missing'> {
  try {
    const video = { facingMode: 'user' };
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: kind === 'duo' });
    } catch (error) {
      if (kind !== 'duo') throw error;
      // A microphone problem is handled on the study page, which explains it; the camera is what matters here.
      stream = await navigator.mediaDevices.getUserMedia({ video, audio: false });
    }
    stream.getTracks().forEach((track) => track.stop());
    return 'ok';
  } catch (error) {
    const missing = error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'NotReadableError');
    return missing ? 'missing' : 'denied';
  }
}

const ID_PROBLEM = {
  empty: 'Please enter your Prolific ID.',
  invalid: 'A Prolific ID has no spaces and none of these characters: { } % < >',
} as const;

async function start(endpoint: string, connectId: string): Promise<void> {
  // A reload of this page after a place was given goes straight to the same page.
  busy('Starting… Please allow the camera if your browser asks, and keep this page open.');
  const camera = askCamera();
  const kept = readKept();
  if (kept && kept.id === connectId) {
    if (await cameraOk(camera)) go(connectId, kept.cond, kept.room);
    return;
  }
  // A link with &only=GROUP puts everyone in that group: no receiver call, no balancing. Prolific's own place count and
  // its exclusion of earlier participants stop repeats and set the size; a room is made here for a duo link.
  const fixed = fixedGroup(window.location.href, kind);
  if (fixed) {
    const room = kind === 'duo' ? randomRoom() : '';
    keep(connectId, fixed, room);
    if (await cameraOk(camera)) go(connectId, fixed, room);
    return;
  }
  let answer: AssignAnswer = await askAssign(endpoint, connectId, fetch, 40000, kind);
  // When many people start at once the receiver answers them one by one, so a call can time out.
  // Try again a few times, a little apart; a place given to a call that timed out comes back as the same group.
  for (let attempt = 2; answer.kind === 'error' && attempt <= ASSIGN_ATTEMPTS; attempt++) {
    busy('Many people are starting right now. Please keep this page open. This can take up to a minute.');
    await wait(1500 + Math.random() * 2500);
    answer = await askAssign(endpoint, connectId, fetch, 40000, kind);
  }
  if (answer.kind === 'go') {
    keep(connectId, answer.cond, answer.room ?? '');
    if (await cameraOk(camera)) go(connectId, answer.cond, answer.room ?? '');
  } else if (answer.kind === 'used') {
    message('You have already taken part', 'Our records show this Prolific ID has already started this study, so it cannot be taken again. Thank you for your interest.');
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

/** Waits for the browser's camera answer; a blocked or missing camera stops here with what to do. */
async function cameraOk(camera: Promise<'ok' | 'denied' | 'missing'>): Promise<boolean> {
  const result = await camera;
  if (result === 'ok') return true;
  message('The camera is needed', result === 'missing'
    ? copy.cameraMissing || 'No camera was found. Connect a webcam, then reload this page.'
    : copy.cameraDenied || 'The camera is blocked. In the address bar, allow the camera for this site, then reload.');
  return false;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function go(connectId: string, cond: EntryGroup, room = ''): void {
  // replace(): the Back button does not come back to this page.
  const url = new URL(studyPageUrl(window.location.href, cond, connectId, room));
  url.searchParams.set('entry', '1');
  url.searchParams.set('go', 'camera');
  window.location.replace(url.toString());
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
