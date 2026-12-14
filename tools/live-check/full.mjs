// Diagnostic only: runs one whole session per site on the LIVE site with fake camera/mic.
// The Sheet write is ALLOWED (pid and Connect ID start with CLAUDE_TEST so the rows can be found and removed).
// Opening the survey (docs.google.com) is blocked.
import { chromium } from 'playwright';

const BASE = 'https://xenia-huang.github.io/study4-ar-tryon/';
const KEY = '58xq5vbeut';
const COND = process.env.COND;
const args = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'];
const joint = COND.startsWith('J');
const t0 = Date.now();
const secs = () => ((Date.now() - t0) / 1000).toFixed(0);

async function open(browser, url, name) {
  const ctx = await browser.newContext({ permissions: ['camera', 'microphone'], viewport: { width: 1366, height: 768 } });
  const s = { name, posts: [], phases: [], nav: null };
  await ctx.route('**/docs.google.com/**', (r) => { s.nav = 'survey blocked'; return r.abort(); });
  const p = await ctx.newPage();
  s.p = p;
  p.on('request', (r) => { if (r.url().includes('script.google.com') && r.method() === 'POST') s.posts.push(r.postData()?.slice(0, 600)); });
  p.on('pageerror', (e) => console.log(`  ${name} pageerror ${e.message.slice(0, 200)}`));
  await p.goto(url);
  return s;
}

async function step(s, storeEnterAt) {
  const p = s.p;
  const phase = await p.evaluate(() => document.querySelector('[data-phase]')?.getAttribute('data-phase') ?? '').catch(() => '?');
  if (phase && s.phases.at(-1) !== phase) { s.phases.push(phase); console.log(`  [${secs()}s] ${s.name} phase=${phase}`); }
  if (Date.now() - (s.lastDump || 0) > 60000) { s.lastDump = Date.now(); const t = await p.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').slice(0, 220)).catch(() => ''); console.log(`  [${secs()}s] ${s.name} screen: ${t}`); }
  const vis = async (sel) => { const l = p.locator(sel).first(); return (await l.count()) && (await l.isVisible().catch(() => false)) && (await l.isEnabled().catch(() => false)) ? l : null; };
  const c = await vis('#connect-id');
  if (c && !(await c.inputValue())) await c.fill(`CLAUDE_TEST_${COND}_${s.name}`);
  await p.locator('[data-tutorial-video]').evaluate((n) => { if (n instanceof HTMLVideoElement && !n.ended) n.dispatchEvent(new Event('ended')); }).catch(() => {});
  if (phase === 'cart') {
    const prod = p.locator('[data-cart-product]').first();
    if (!s.added && await prod.count()) { await prod.click().catch(() => {}); s.added = true; return; }
    const buy = await vis('#cart-buy');
    if (buy) { await buy.click(); return; }
  }
  if (phase === 'store') {
    if (!storeEnterAt[s.name]) storeEnterAt[s.name] = Date.now();
    if (Date.now() - storeEnterAt[s.name] < 20000) return;
  }
  for (const sel of ['#allow', '#webcam-next', '#tutorial-video-next', '#tutorial-next', '#tutorial-skip', '#enter-store', '#finish-confirm', '#finish-store', '#confirm-clips']) {
    const l = await vis(sel);
    if (l) { await l.click().catch(() => {}); return; }
  }
}

async function bodyInfo(p) {
  return p.evaluate(() => ({ hasChinese: /[一-鿿]/.test(document.body.innerText), text: document.body.innerText.slice(0, 160).replace(/\s+/g, ' ') })).catch(() => ({}));
}

const A = await chromium.launch({ args });
const pidHost = `CLAUDE_TEST_${COND.replace('-', '')}_host`;
const host = await open(A, `${BASE}?v=${Date.now()}&k=${KEY}&cond=${encodeURIComponent(COND)}&pid=${pidHost}`, joint ? 'host' : 'solo');
const sides = [host];
console.log(`${COND} first page: ${JSON.stringify(await bodyInfo(host.p))}`);
if (joint) {
  await host.p.waitForURL(/room=/, { timeout: 20000 });
  const share = new URL(host.p.url());
  share.searchParams.delete('seat');
  share.searchParams.set('pid', `CLAUDE_TEST_${COND.replace('-', '')}_guest`);
  const B = await chromium.launch({ args });
  sides.push(await open(B, share.toString(), 'guest'));
}
const storeEnterAt = {};
while (Date.now() - t0 < 16 * 60000) {
  for (const s of sides) await step(s, storeEnterAt);
  if (sides.every((s) => s.posts.length || s.nav)) break;
  await host.p.waitForTimeout(1000);
}
await host.p.waitForTimeout(4000);
for (const s of sides) {
  const info = await bodyInfo(s.p);
  console.log(`${COND} ${s.name}: phases=${s.phases.join('>')} posts=${s.posts.length} survey=${s.nav ?? 'not reached'} chineseOnEnd=${info.hasChinese}`);
  for (const b of s.posts) console.log(`  POST ${b}`);
}
process.exit(0);
