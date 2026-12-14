// Screenshots the tutorial video page (cond=IH, sim mode: nothing is sent to the Sheet) while the hold cue should show.
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
const OUT = process.argv[2] || 'cue-shots';
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } });
p.on('console', (m) => console.log('console:', m.text()));
await p.goto('http://127.0.0.1:4173/?key=testkey123&sim=1&stableMs=150&cond=IH&pid=cue-shot');
await p.locator('#allow').click();
await p.locator('#webcam-next').waitFor();
await p.waitForFunction(() => !document.querySelector('#webcam-next')?.disabled, null, { timeout: 30000 });
await p.locator('#webcam-next').click();
await p.locator('[data-tutorial-video]').waitFor();
const timeline = [];
const state = () => p.evaluate(() => {
  const v = document.querySelector('[data-tutorial-video]');
  const c = document.querySelector('[data-hold-cue]');
  return { t: Math.round(v.currentTime * 100) / 100, paused: v.paused, err: v.error && v.error.code, ready: v.readyState, cueShown: !c.hidden, cueText: c.innerText, bodyEnOnly: document.body.classList.contains('en-only') };
});
const shots = [10, 14.5, 17.5, 21];
let i = 0;
const start = Date.now();
while (Date.now() - start < 60000) {
  const s = await state();
  timeline.push(s);
  if (i < shots.length && s.t >= shots[i]) { await p.screenshot({ path: `${OUT}/cue_${String(shots[i]).replace('.', '_')}s.png` }); i++; }
  if (s.t >= 23 || s.err) break;
  await p.waitForTimeout(250);
}
writeFileSync(`${OUT}/timeline.json`, JSON.stringify(timeline, null, 1));
console.log(JSON.stringify(timeline.filter((_, k) => k % 4 === 0)));
await browser.close();
