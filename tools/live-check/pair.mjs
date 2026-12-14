// Diagnostic only: pairs two browsers on the LIVE site for each duo condition, with fake camera and mic.
// Nothing reaches the Google Sheet: every request to script.google.com is aborted.
import { chromium } from 'playwright';

const BASE = 'https://xenia-huang.github.io/study4-ar-tryon/';
const KEY = '58xq5vbeut';
const CONDS = (process.env.CONDS || 'JH,JH-EN,JL').split(',');
const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'];

async function turnCheck() {
  const b = await chromium.launch({ args });
  const p = await b.newPage();
  await p.goto('about:blank');
  const out = await p.evaluate(async () => {
    const pc = new RTCPeerConnection({
      iceTransportPolicy: 'relay',
      iceServers: [{ urls: ['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username: 'peerjs', credential: 'peerjsp' }],
    });
    const cands = [];
    const errs = [];
    pc.onicecandidate = (e) => { if (e.candidate) cands.push(e.candidate.candidate); };
    pc.onicecandidateerror = (e) => errs.push(`${e.url} ${e.errorCode} ${e.errorText}`);
    pc.createDataChannel('x');
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((r) => setTimeout(r, 8000));
    return { relayCandidates: cands.filter((c) => c.includes('relay')).length, errs };
  });
  console.log('TURN (peerjs free relay) check:', JSON.stringify(out));
  await b.close();
}

async function openSide(browser, url, name) {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1366, height: 768 } });
  await ctx.route('**/script.google.com/**', (r) => r.abort());
  const p = await ctx.newPage();
  const logs = [];
  p.on('console', (m) => { if (/peer|live|rtc|ice|signal/i.test(m.text())) logs.push(m.text().slice(0, 200)); });
  p.on('pageerror', (e) => logs.push('pageerror ' + e.message));
  await p.goto(url);
  return { ctx, p, logs, name };
}

async function status(p) {
  return p.evaluate(() => [...document.querySelectorAll('[data-live-status]')].map((e) => e.innerText.split('\n')[0]).join(' / ')).catch(() => '?');
}

async function tryCond(cond, browserA, browserB) {
  const host = await openSide(browserA, `${BASE}?k=${KEY}&cond=${encodeURIComponent(cond)}`, 'host');
  await host.p.waitForURL(/room=/, { timeout: 20000 });
  const share = new URL(host.p.url());
  share.searchParams.delete('pid');
  share.searchParams.delete('seat');
  const guest = await openSide(browserB, share.toString(), 'guest');
  for (const side of [host, guest]) {
    const c = side.p.locator('#connect-id');
    if (await c.count()) await c.fill(`CLAUDE_TEST_${side.name}`);
    await side.p.locator('#allow').click().catch((e) => side.logs.push('allow click failed ' + e.message));
  }
  let ok = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 45000) {
    const [a, b] = [await status(host.p), await status(guest.p)];
    if (/Connected/.test(a) && /Connected/.test(b)) { ok = true; break; }
    await host.p.waitForTimeout(1000);
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`${cond}: ${ok ? 'CONNECTED' : 'NOT CONNECTED'} after ${secs}s; host="${await status(host.p)}" guest="${await status(guest.p)}" room=${share.searchParams.get('room')} shareCond=${share.searchParams.get('cond')}`);
  if (!ok) for (const s of [host, guest]) console.log(`  ${s.name} logs:`, s.logs.slice(-15).join(' | '));
  await host.ctx.close();
  await guest.ctx.close();
}

await turnCheck();
// Two separate browser processes, like two computers on one network.
const A = await chromium.launch({ args });
const B = await chromium.launch({ args });
for (const cond of CONDS) {
  for (let i = 0; i < 2; i++) await tryCond(cond, A, B);
}
await A.close();
await B.close();
