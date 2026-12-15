// Diagnostic only: screenshots of the start pages with every Google call answered here (nothing is written).
import { chromium } from 'playwright';
const base = 'http://localhost:4173/study4-ar-tryon/';
const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
let lastCtx;
async function page() {
  if (lastCtx) await lastCtx.close().catch(() => {});
  const ctx = lastCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ['camera', 'microphone'] });
  await ctx.route(/script\.google(usercontent)?\.com/, async (route) => {
    const u = new URL(route.request().url());
    const a = u.searchParams.get('action');
    let body = { ok: true, row: 3 };
    if (a === 'assign') {
      const id = u.searchParams.get('id');
      body = id === 'USED1' ? { ok: true, result: 'used' } : u.searchParams.get('kind') === 'duo'
        ? { ok: true, result: 'assigned', cond: 'JH-EN', room: 'k7m2qx' } : { ok: true, result: 'assigned', cond: 'IH' };
    } else if (a === 'turn') body = { ok: true, iceServers: [] };
    else if (a === 'room') body = { ok: true, cond: 'JH-EN' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  return ctx.newPage();
}
const shot = async (p, name) => { await p.screenshot({ path: `shots/${name}.png` }); console.log('shot', name, p.url()); };

let p = await page();
p.on('console', (m) => console.log('console', m.type(), m.text().slice(0, 200)));
await p.goto(base + 'solo.html?k=58xq5vbeut'); await p.waitForTimeout(4000);
console.log('BODY', (await p.locator('body').innerText()).slice(0, 400)); await shot(p, '0-first');
await p.waitForSelector('#entry-id'); await shot(p, '1-solo-start');
await p.fill('#entry-id', 'DEMO1'); await p.click('[data-entry-allow]');
await p.waitForURL(/cond=IH/); await p.waitForTimeout(5000); await shot(p, '2-solo-camera-check');

p = await page();
await p.goto(base + 'solo.html?k=58xq5vbeut'); await p.fill('#entry-id', 'USED1'); await p.click('[data-entry-allow]');
try { await p.waitForFunction(() => /already/i.test(document.body.innerText), null, { timeout: 45000 }); }
catch (e) { console.log('USED BODY', (await p.locator('body').innerText()).slice(0, 500)); }
await shot(p, '3-used-id');

p = await page();
await p.goto(base + 'duo.html?k=58xq5vbeut'); await p.waitForSelector('#entry-id'); await shot(p, '4-duo-start');
await p.fill('#entry-id', 'DEMO2'); await p.click('[data-entry-allow]');
await p.waitForURL(/cond=JH-EN/); await p.waitForTimeout(6000); await shot(p, '5-duo-host-camera-check');
console.log('DUO BODY', (await p.locator('body').innerText()).slice(0, 600));
const link = (await p.locator('[data-live-link]').first().textContent())?.trim();
console.log('share link', link);

if (link) {
  const f = await page();
  await f.goto(link.replace('https://xenia-huang.github.io/study4-ar-tryon/', base)); await f.waitForTimeout(6000); console.log('FRIEND BODY', (await f.locator('body').innerText()).slice(0, 500));
  await shot(f, '6-friend-start');
}
await browser.close();
