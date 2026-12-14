// Diagnostic only: pairs two browsers on the LIVE site for each duo condition, with fake camera and mic.
// Nothing reaches the Google Sheet: every request to script.google.com is aborted.
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'https://xenia-huang.github.io/study4-ar-tryon/';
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
  // Relay credentials (GET ?action=turn) may load; every write (POST, beacon) to the Sheet is blocked.
  await ctx.route('**/script.google.com/**', (r) => (r.request().method() === 'GET' ? r.continue() : r.abort()));
  await ctx.addInitScript((relayOnly) => {
    navigator.sendBeacon = () => true;
    const Orig = window.RTCPeerConnection;
    window.__pcs = [];
    window.RTCPeerConnection = function (cfg, ...rest) {
      const c = { ...(cfg || {}) };
      if (relayOnly) c.iceTransportPolicy = 'relay';
      const pc = new Orig(c, ...rest);
      window.__pcs.push(pc);
      return pc;
    };
    window.RTCPeerConnection.prototype = Orig.prototype;
    Object.setPrototypeOf(window.RTCPeerConnection, Orig);
  }, !!process.env.RELAY_ONLY);
  const p = await ctx.newPage();
  const logs = [];
  p.on('console', (m) => { if (/peer|live|rtc|ice|signal/i.test(m.text())) logs.push(m.text().slice(0, 200)); });
  p.on('pageerror', (e) => logs.push('pageerror ' + e.message));
  await p.goto(url);
  return { ctx, p, logs, name };
}

async function toStore(p) {
  const click = async (sel) => { const l = p.locator(sel); if (await l.count() && await l.isVisible() && await l.isEnabled()) { await l.click().catch(() => {}); return true; } return false; };
  for (let i = 0; i < 60; i++) {
    if (await p.locator('[data-phase="store"]').count()) return;
    await click('#webcam-next');
    if (await p.locator('[data-tutorial-video]').count()) await p.keyboard.press('Control+s').catch(() => {});
    await click('#tutorial-video-next'); await click('#tutorial-next'); await click('#enter-store');
    await p.waitForTimeout(1000);
  }
}

async function videoInfo(p) {
  return p.evaluate(async () => {
    const v = document.querySelector('[data-partner-video]');
    if (!(v instanceof HTMLVideoElement)) return { present: false };
    const f0 = v.getVideoPlaybackQuality?.().totalVideoFrames ?? -1;
    await new Promise((r) => setTimeout(r, 4000));
    const f1 = v.getVideoPlaybackQuality?.().totalVideoFrames ?? -1;
    const s = v.srcObject;
    return { present: true, hidden: v.hidden, w: v.videoWidth, h: v.videoHeight, paused: v.paused, framesIn4s: f1 - f0,
      tracks: s instanceof MediaStream ? s.getVideoTracks().map((t) => `${t.readyState}${t.muted ? ' muted' : ''}`) : 'none' };
  });
}

async function pathInfo(p) {
  return p.evaluate(async () => {
    const out = [];
    for (const pc of window.__pcs || []) {
      if (pc.connectionState === 'closed') continue;
      const stats = await pc.getStats();
      let pair = null;
      stats.forEach((r) => { if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = r; });
      const local = pair && stats.get(pair.localCandidateId);
      out.push(`${pc.connectionState}:${local ? local.candidateType + '/' + (local.relayProtocol || local.protocol) : 'none'}`);
    }
    return out.join(',');
  });
}

async function status(p) {
  return p.evaluate(() => [...document.querySelectorAll('[data-live-status]')].map((e) => e.innerText.split('\n')[0]).join(' / ')).catch(() => '?');
}

async function tryCond(cond, browserA, browserB) {
  const host = await openSide(browserA, `${BASE}?v=${Date.now()}&k=${KEY}&cond=${encodeURIComponent(cond)}`, 'host');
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
  if (ok) {
    for (const s of [host, guest]) console.log(`  ${cond} ${s.name} startPath=${await pathInfo(s.p)} consentMentionsRelay=${await s.p.evaluate(() => document.body.innerText.includes('encrypted relay server (Cloudflare)'))} zh=${await s.p.evaluate(() => document.body.innerText.includes('中繼伺服器'))}`);
    await Promise.all([host, guest].map((s) => toStore(s.p)));
    for (const s of [host, guest]) console.log(`  ${cond} ${s.name} path=${await pathInfo(s.p)}`);
    for (const s of [host, guest]) console.log(`  ${cond} ${s.name} phase=${await s.p.evaluate(() => document.querySelector('[data-phase]')?.getAttribute('data-phase'))} partnerVideo=${JSON.stringify(await videoInfo(s.p))}`);
  }
  await host.ctx.close();
  await guest.ctx.close();
}

console.log(`RELAY_ONLY=${!!process.env.RELAY_ONLY}`);
// Two separate browser processes, like two computers on one network.
const A = await chromium.launch({ args });
const B = await chromium.launch({ args });
for (const cond of CONDS) {
  for (let i = 0; i < Number(process.env.REPEAT || 1); i++) await tryCond(cond, A, B);
}
await A.close();
await B.close();
