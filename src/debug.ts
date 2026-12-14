import './styles.css';
import { loadConfig } from './config/load';
import { Tracker } from './tracking/tracker';
import type { AppConfig } from './types';
import { randomRoom } from './partner/protocol';
import { assetUrl, keyMatches, sha256Hex } from './util';

const root = document.querySelector<HTMLElement>('#debug-root');
const expected = __RESEARCHER_KEY_SHA256__;
const params = new URLSearchParams(window.location.search);
const key = params.get('key') ?? '';

if (root) void render(root);

async function render(host: HTMLElement): Promise<void> {
  if (!/^[a-f0-9]{64}$/.test(expected)) {
    host.innerHTML = `<main class="debug"><h1>Researcher page</h1><p>This build has no researcher key. Locally, copy <code>config/local.example.json</code> to <code>config/local.json</code>, set <code>researcherKey</code>, and rebuild. On GitHub Pages, add a repository secret named <code>RESEARCHER_KEY</code> and re-run the Pages workflow. Only a SHA-256 hash of the passphrase is published.</p></main>`;
    return;
  }
  if (!key) {
    host.innerHTML = `<main class="debug"><h1>Researcher page</h1><form id="key-form"><label>Researcher key <input name="key" type="password" autocomplete="current-password" /></label><button type="submit">Continue</button></form></main>`;
    host.querySelector('#key-form')?.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(event.target as HTMLFormElement);
      const next = new URL(window.location.href);
      next.searchParams.set('key', String(data.get('key') ?? ''));
      window.location.href = next.toString();
    });
    return;
  }
  if (!keyMatches(expected, await sha256Hex(key))) {
    host.innerHTML = `<main class="debug"><h1>This page is not available.</h1></main>`;
    return;
  }
  const config = await loadConfig();
  host.innerHTML = page(config);
  bind(host, config);
}

function page(config: AppConfig): string {
  const conds = ['JH', 'JH-EN', 'JL', 'IH', 'IL', 'WH', 'WL', 'PA', 'PJSMOKE'];
  return `<main class="debug">
    <header><p class="brand">${escapeHtml(config.brand.name)}</p><h1>Researcher debug</h1></header>
    <p class="note">Low PSC is not applied in this build. Sliders are stored on the session and written into the log as configured values. The store still responds immediately, on target, and consistently.</p>
    <section>
      <h2>Launch a session</h2>
      <div class="conds">${conds.map((code) => `<button type="button" data-cond="${code}">${code}</button>`).join('')}</div>
      <label><input id="sim" type="checkbox" checked /> Simulation mode (no camera, keyboard gestures)</label>
      <label>Store seconds <input id="store-seconds" type="number" min="1" max="300" value="300" /></label>
      <label>Handoff delay ms <input id="handoff-ms" type="number" min="200" max="120000" value="1500" /></label>
      <button type="button" id="launch">Open participant view</button>
    </section>
    <section>
      <h2>PSC hook values</h2>
      <label>Delay ms <input id="delay" type="range" min="0" max="2000" value="${config.psc.profiles.A.responseDelayMs}" /> <output id="delay-out"></output></label>
      <label>Jitter px <input id="jitter" type="range" min="0" max="200" value="${config.psc.profiles.A.locationJitterPx}" /> <output id="jitter-out"></output></label>
      <label>Consistency <input id="consistency" type="range" min="0" max="1" step="0.05" value="${config.psc.profiles.A.consistency}" /> <output id="consistency-out"></output></label>
      <label><input id="reactive" type="checkbox" ${config.psc.reactiveJoin ? 'checked' : ''}/> reactiveJoin (joint only; partner copies an unmatched effect gesture)</label>
      <p>Assigned low profile in config: <strong>${config.psc.lowProfile}</strong>. Profiles B–D and yoked replay are deferred.</p>
    </section>
    <section>
      <h2>Live two-person test</h2>
      <p>Scripted partners stay the default. These links add <code>partner=live</code> for one room. Open them on two devices. Video goes browser to browser. PeerJS only helps them find each other, and some networks block that without a relay.</p>
      <button type="button" id="live-links">Make a room</button>
      <pre id="live-out">No room yet.</pre>
    </section>
    <section>
      <h2>Partner script</h2>
      <textarea id="script" rows="14">${escapeHtml(JSON.stringify(config.script, null, 2))}</textarea>
      <button type="button" id="save-script">Use this script on the next launch</button>
      <p id="script-msg"></p>
    </section>
    <section>
      <h2>Tracking models</h2>
      <button type="button" id="check-models">Load face and hand models</button>
      <p id="model-status">Not checked yet.</p>
    </section>
    <section>
      <h2>Brand and catalog</h2>
      <pre id="brand-view"></pre>
    </section>
    <section>
      <h2>Last session log</h2>
      <button type="button" id="refresh-log">Reload</button>
      <button type="button" id="download-log">Download</button>
      <button type="button" id="export-donor">Export donor timeline</button>
      <pre id="log-view">No log in this tab yet.</pre>
    </section>
    <section>
      <h2>Donor import</h2>
      <input id="donor-file" type="file" accept="application/json" />
      <p id="donor-msg">Profile D replay is not active. An imported file is kept in this tab for a later build.</p>
    </section>
    <section>
      <h2>Keyboard in simulation</h2>
      <p>← → swipe, P pinch, U one hand, B both hands, S pinch the stage, M mark a clip, E end the store, 1–4 emoji. Add <code>hud=1</code> to a launch URL to show the live tracking panel.</p>
    </section>
  </main>`;
}

function bind(host: HTMLElement, config: AppConfig): void {
  const delay = host.querySelector<HTMLInputElement>('#delay')!;
  const jitter = host.querySelector<HTMLInputElement>('#jitter')!;
  const consistency = host.querySelector<HTMLInputElement>('#consistency')!;
  const show = () => {
    host.querySelector('#delay-out')!.textContent = delay.value;
    host.querySelector('#jitter-out')!.textContent = jitter.value;
    host.querySelector('#consistency-out')!.textContent = consistency.value;
  };
  delay.addEventListener('input', show);
  jitter.addEventListener('input', show);
  consistency.addEventListener('input', show);
  show();
  host.querySelector('#brand-view')!.textContent = JSON.stringify({ brand: config.brand, counts: { sunglasses: config.catalog.sunglasses.length, hats: config.catalog.hats.length }, names: [...config.catalog.sunglasses, ...config.catalog.hats].map((item) => item.name) }, null, 2);

  host.querySelector('#launch')?.addEventListener('click', () => launch(host, 'JH'));
  host.querySelectorAll<HTMLButtonElement>('[data-cond]').forEach((button) => {
    button.addEventListener('click', () => launch(host, button.dataset.cond ?? 'JH'));
  });
  host.querySelector('#save-script')?.addEventListener('click', () => {
    const msg = host.querySelector('#script-msg')!;
    try {
      const parsed = JSON.parse((host.querySelector('#script') as HTMLTextAreaElement).value) as { actions?: unknown[] };
      if (!Array.isArray(parsed.actions)) throw new Error('Script needs an actions array.');
      sessionStorage.setItem('study4.script', JSON.stringify(parsed));
      msg.textContent = `Saved ${parsed.actions.length} actions for the next launch.`;
    } catch (error) {
      msg.textContent = error instanceof Error ? error.message : 'Could not read the script.';
    }
  });
  host.querySelector('#live-links')?.addEventListener('click', () => {
    const room = randomRoom();
    const home = new URL('./', window.location.href);
    const link = (pid: string) => {
      const url = new URL(home);
      url.searchParams.set('pid', pid);
      url.searchParams.set('cond', 'JH');
      url.searchParams.set('partner', 'live');
      url.searchParams.set('room', room);
      if (key) url.searchParams.set('key', key);
      return url.toString();
    };
    host.querySelector('#live-out')!.textContent = `${link('LIVE-A')}\n${link('LIVE-B')}`;
  });
  host.querySelector('#check-models')?.addEventListener('click', () => void checkModels(host));
  host.querySelector('#refresh-log')?.addEventListener('click', () => showLog(host));
  host.querySelector('#download-log')?.addEventListener('click', () => {
    const raw = sessionStorage.getItem('study4.lastLog');
    if (!raw) return;
    download(raw, 'study4-last-log.json');
  });
  host.querySelector('#export-donor')?.addEventListener('click', () => exportDonor());
  host.querySelector<HTMLInputElement>('#donor-file')?.addEventListener('change', (event) => void importDonor(event, host));
  showLog(host);
}

function launch(host: HTMLElement, cond: string): void {
  sessionStorage.setItem('study4.pscOverride', JSON.stringify({
    responseDelayMs: Number((host.querySelector('#delay') as HTMLInputElement).value),
    locationJitterPx: Number((host.querySelector('#jitter') as HTMLInputElement).value),
    consistency: Number((host.querySelector('#consistency') as HTMLInputElement).value),
  }));
  sessionStorage.setItem('study4.reactiveSet', '1');
  sessionStorage.setItem('study4.reactive', (host.querySelector('#reactive') as HTMLInputElement).checked ? '1' : '0');
  const sim = (host.querySelector('#sim') as HTMLInputElement).checked;
  const seconds = Number((host.querySelector('#store-seconds') as HTMLInputElement).value) || 300;
  const handoff = Number((host.querySelector('#handoff-ms') as HTMLInputElement).value) || 1500;
  const url = new URL('index.html', window.location.href);
  url.searchParams.set('pid', `debug-${Date.now().toString(36)}`);
  url.searchParams.set('cond', cond);
  url.searchParams.set('key', key);
  if (sim) url.searchParams.set('sim', '1');
  url.searchParams.set('storeMs', String(Math.round(seconds * 1000)));
  url.searchParams.set('handoffMs', String(handoff));
  url.searchParams.set('stableMs', '200');
  window.location.href = url.toString();
}

async function checkModels(host: HTMLElement): Promise<void> {
  const status = host.querySelector('#model-status')!;
  status.textContent = 'Loading models…';
  const tracker = new Tracker();
  try {
    await tracker.init(
      assetUrl('models/wasm').replace(/\/$/, ''),
      assetUrl('models/face_landmarker.task'),
      assetUrl('models/hand_landmarker.task'),
      0.5,
    );
    status.textContent = 'FaceLandmarker and HandLandmarker loaded on this computer.';
  } catch (error) {
    status.textContent = error instanceof Error ? `Model load failed: ${error.message}` : 'Model load failed.';
  } finally {
    tracker.close();
  }
}

function showLog(host: HTMLElement): void {
  const raw = sessionStorage.getItem('study4.lastLog');
  const view = host.querySelector('#log-view')!;
  if (!raw) {
    view.textContent = 'No log in this tab yet.';
    return;
  }
  view.textContent = raw.slice(0, 4000);
}

function exportDonor(): void {
  const raw = sessionStorage.getItem('study4.lastLog');
  if (!raw) return;
  const log = JSON.parse(raw) as { events?: { type: string; tMs?: number; action?: string; name?: string }[] };
  const events = (log.events ?? []).filter((event) => event.type === 'action' || event.type === 'effect');
  download(JSON.stringify({ source: 'study4-donor', note: 'Profile D replay is not active in this build.', events }, null, 2), 'study4-donor.json');
}

async function importDonor(event: Event, host: HTMLElement): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0];
  const msg = host.querySelector('#donor-msg')!;
  if (!file) return;
  try {
    const text = await file.text();
    JSON.parse(text);
    sessionStorage.setItem('study4.donor', text);
    msg.textContent = `Imported ${file.name}. Replay is not applied in this build.`;
  } catch {
    msg.textContent = 'That file is not JSON.';
  }
}

function download(text: string, filename: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
}
