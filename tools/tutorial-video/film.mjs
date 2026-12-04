// Films the Studio Store gesture tutorial from the app's sim mode (the dummy is the sim figure).
// Usage: node film.mjs <outDir> [sceneName ...]   (no names = all scenes)
import { chromium } from '/home/claude/study4-ar-tryon/node_modules/playwright/index.mjs';
import { mkdirSync, writeFileSync } from 'fs';

const OUT = process.argv[2] || '/home/claude/video/frames';
const ONLY = process.argv.slice(3);
const W = 1280, H = 720;

const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: W, height: H } });
p.on('pageerror', (e) => console.log('err:', e.message));
await p.goto('http://127.0.0.1:4173/?pid=DEMO&cond=IH&key=testkey123&sim=1&stableMs=200&storeMs=900000');
const clickIf = async (id) => { const l = p.locator(id); if (await l.count() && await l.isVisible() && await l.isEnabled()) { await l.click().catch(() => {}); return true; } return false; };
for (let i = 0; i < 20; i++) { if (await p.locator('.float-side, [data-tutorial-video]').count()) break; await clickIf('#allow'); await clickIf('#webcam-next'); await p.waitForTimeout(400); }
if (await p.locator('[data-tutorial-video]').count()) {
  // Video tutorial build: fast-forward the video to reach the store.
  await p.locator('[data-tutorial-video]').evaluate((v) => { v.playbackRate = 16; });
  await p.waitForFunction(() => document.querySelector('[data-tutorial-video]')?.ended, null, { timeout: 30000 });
  await p.click('#tutorial-video-next');
} else {
  await p.keyboard.press('ArrowRight'); await p.click('.float-side.left .item >> nth=1'); await p.keyboard.press('u'); await p.keyboard.press('b');
  await p.click('[data-effect="spotlight"]'); await p.keyboard.press('u'); await p.waitForTimeout(600);
}
for (let i = 0; i < 10; i++) { await clickIf('#tutorial-next'); await clickIf('#enter-store'); await p.waitForTimeout(400); if (await p.locator('[data-timer]').count()) break; }
await p.waitForTimeout(800);

// Overlay: captions, step badge, animated hand, title cards.
await p.addStyleTag({ content: `
  .sim-badge, .hud-bar, .toast-hint, [data-hint] { display: none !important; }
  #demo { position: fixed; inset: 0; pointer-events: none; z-index: 99999; font-family: Inter, "Noto Sans", system-ui, sans-serif; }
  #demo .cap { position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); width: min(760px, 70vw); background: rgba(28, 24, 21, 0.86); color: #fff; border-radius: 18px; padding: 14px 22px 16px; text-align: center; transition: opacity .35s; }
  #demo .cap h2 { margin: 0; font-size: 30px; font-weight: 800; letter-spacing: .2px; }
  #demo .cap p { margin: 6px 0 0; font-size: 19px; color: #f3e7d8; line-height: 1.35; }
  #demo .badge { position: absolute; left: 24px; top: 20px; background: #c76b2a; color: #fff; font-weight: 800; font-size: 18px; border-radius: 999px; padding: 6px 14px; transition: opacity .35s; }
  #demo .hand { position: absolute; font-size: 92px; line-height: 1; transform: translate(-50%, -50%); transition: left .7s ease-in-out, top .7s ease-in-out, opacity .3s; filter: drop-shadow(0 6px 10px rgba(0,0,0,.35)); }
  #demo .dcard { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; box-sizing: border-box; margin: 0; max-width: none; display: grid; place-content: center; text-align: center; background: linear-gradient(160deg, #f7efe4, #e9d9c3); color: #2b2622; transition: opacity .5s; }
  #demo .dcard h1 { font-size: 54px; margin: 0 0 14px; font-weight: 800; }
  #demo .dcard p { font-size: 24px; margin: 6px 0; color: #5a4d42; }
  #demo .dcard .row { margin-top: 26px; font-size: 64px; display: flex; justify-content: center; gap: 40px; }
  #demo .hide { opacity: 0; }
` });
await p.evaluate(() => {
  const d = document.createElement('div');
  d.id = 'demo';
  d.innerHTML = '<div class="badge hide"></div><div class="cap hide"><h2></h2><p></p></div><div class="hand hand-a hide">✋</div><div class="hand hand-b hide">✋</div><div class="dcard hide"></div>';
  document.body.appendChild(d);
});
const ui = {
  cap: (title, text) => p.evaluate(([t, x]) => { const c = document.querySelector('#demo .cap'); c.querySelector('h2').textContent = t; c.querySelector('p').textContent = x; c.classList.toggle('hide', !t); }, [title, text]),
  badge: (text) => p.evaluate((t) => { const e = document.querySelector('#demo .badge'); e.textContent = t; e.classList.toggle('hide', !t); }, text),
  hand: (which, emoji, x, y, show = true, instant = false) => p.evaluate(([w, em, x, y, s, inst]) => {
    const e = document.querySelector(`#demo .hand-${w}`);
    if (inst) e.style.transition = 'none';
    e.textContent = em; e.style.left = `${x * 100}%`; e.style.top = `${y * 100}%`; e.classList.toggle('hide', !s);
    if (inst) { void e.offsetWidth; e.style.transition = ''; }
  }, [which, emoji, x, y, show, instant]),
  card: (html) => p.evaluate((h) => { const e = document.querySelector('#demo .dcard'); if (h) e.innerHTML = h; e.classList.toggle('hide', !h); }, html),
};
const st = await p.locator('.store').boundingBox();
const norm = async (sel) => { const bb = await p.locator(sel).boundingBox(); return [(bb.x + bb.width / 2 - st.x) / st.width, (bb.y + bb.height / 2 - st.y) / st.height]; };
const page = (x, y) => [(st.x + x * st.width) / W, (st.y + y * st.height) / H];
const simHand = (x, y, pinch) => p.evaluate(([x, y, pi]) => window.__study4.setHand(x == null ? null : { rawX: 1 - x, rawY: y, pinch: pi }), [x, y, pinch]);
const wait = (ms) => p.waitForTimeout(ms);
/** Moves the real sim hand (cursor) and the drawn hand together. */
async function glide(x0, y0, x1, y1, pinch, ms, emoji) {
  const n = Math.max(1, Math.round(ms / 40));
  for (let i = 0; i <= n; i++) {
    const t = i / n, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e;
    await simHand(x, y, pinch);
    const [hx, hy] = page(x, y);
    await ui.hand('a', emoji, hx + 0.02, hy + 0.06, true, true);
    await wait(40);
  }
}

// Frame capture runs alongside the scenes.
let capturing = null;
async function capture(dir) {
  mkdirSync(dir, { recursive: true });
  const frames = [];
  let stop = false;
  const t0 = Date.now();
  const loop = (async () => {
    while (!stop) {
      const buf = await p.screenshot({ type: 'jpeg', quality: 92 });
      frames.push({ t: Date.now() - t0, buf });
    }
  })();
  return async () => {
    stop = true; await loop;
    const end = Date.now() - t0;
    let list = 'ffconcat version 1.0\n';
    frames.forEach((f, i) => {
      const name = `f${String(i).padStart(5, '0')}.jpg`;
      writeFileSync(`${dir}/${name}`, f.buf);
      const next = i + 1 < frames.length ? frames[i + 1].t : end;
      list += `file ${name}\nduration ${((next - f.t) / 1000).toFixed(4)}\n`;
    });
    list += `file f${String(frames.length - 1).padStart(5, '0')}.jpg\n`;
    writeFileSync(`${dir}/list.ffconcat`, list);
    return { frames: frames.length, seconds: end / 1000 };
  };
}

const [g0x, g0y] = await norm('.float-side.left .item >> nth=0');
const [g3x, g3y] = await norm('.float-side.left .item >> nth=3');
const [h1x, h1y] = await norm('.float-side.right .item >> nth=1');
const [spx, spy] = await norm('[data-effect="spotlight"]');
const FACE = [0.5, 0.42];
const reset = async () => { await ui.hand('a', '✋', 0, 0, false, true); await ui.hand('b', '✋', 0, 0, false, true); await simHand(null); };

const scenes = {
  async title() {
    await ui.card(`<h1>Welcome to Studio Store</h1><p>You shop with your hands in front of the camera.</p><p>No mouse or keyboard needed.</p><div class="row">✋ 🤏 🙌</div>`);
    await wait(4200);
  },
  async swipe() {
    await ui.card(''); await ui.badge('1 / 6'); await ui.cap('Swipe to browse', 'Move an open hand left or right. The highlight moves to the next product.');
    for (let k = 0; k < 2; k++) {
      await glide(0.62, 0.62, 0.38, 0.62, 0.2, 700, '✋'); await p.keyboard.press('ArrowRight'); await wait(500);
      await glide(0.38, 0.62, 0.62, 0.62, 0.2, 700, '✋'); await p.keyboard.press('ArrowRight'); await wait(500);
    }
    await reset(); await wait(500);
  },
  async pinch() {
    await ui.badge('2 / 6'); await ui.cap('Pinch to try on', 'Point at a product, pinch your thumb and index finger, and bring it to your face.');
    for (const [x, y] of [[g0x, g0y], [h1x, h1y]]) {
      await glide(0.5, 0.75, x, y, 0.2, 900, '✋'); await wait(350);
      await simHand(x, y, 0.01); await ui.hand('a', '🤏', ...page(x, y).map((v, i) => v + (i ? 0.06 : 0.02)), true, true); await wait(450);
      await glide(x, y, FACE[0], FACE[1], 0.01, 1000, '🤏'); await wait(250);
      await simHand(FACE[0], FACE[1], 0.2); await ui.hand('a', '✋', ...page(FACE[0], FACE[1]).map((v, i) => v + (i ? 0.06 : 0.02)), true, true); await wait(900);
    }
    await reset(); await wait(600);
  },
  async color() {
    await ui.badge('3 / 6'); await ui.cap('Raise one hand to change color', 'Left hand above your head: sunglasses color. Right hand: hat color.');
    for (let k = 0; k < 2; k++) {
      await ui.hand('a', '✋', 0.3, 0.85, true, true); await wait(120); await ui.hand('a', '✋', 0.38, 0.2); await wait(700); await p.keyboard.press('u'); await wait(700);
      await ui.hand('a', '✋', 0.3, 0.85, false); await wait(400);
      await ui.hand('b', '✋', 0.7, 0.85, true, true); await wait(120); await ui.hand('b', '✋', 0.62, 0.2); await wait(700); await p.keyboard.press('i'); await wait(700);
      await ui.hand('b', '✋', 0.7, 0.85, false); await wait(400);
    }
    await reset(); await wait(300);
  },
  async light() {
    await ui.badge('4 / 6'); await ui.cap('Raise both hands to change the light', 'Both hands above your head. Each raise switches to the next light.');
    for (let k = 0; k < 3; k++) {
      await ui.hand('a', '✋', 0.32, 0.85, true, true); await ui.hand('b', '✋', 0.68, 0.85, true, true); await wait(120);
      await ui.hand('a', '✋', 0.38, 0.18); await ui.hand('b', '✋', 0.62, 0.18); await wait(750); await p.keyboard.press('b'); await wait(800);
      await ui.hand('a', '✋', 0.32, 0.85, false); await ui.hand('b', '✋', 0.68, 0.85, false); await wait(450);
    }
    await reset(); await wait(300);
  },
  async effects() {
    await ui.badge('5 / 6'); await ui.cap('Start a store effect', 'Pinch an effect at the top, then do its gesture. Spotlight: raise one hand.');
    await glide(0.5, 0.7, spx, spy, 0.2, 900, '✋'); await wait(300);
    await ui.hand('a', '🤏', ...page(spx, spy).map((v, i) => v + (i ? 0.06 : 0.02)), true, true);
    await simHand(null); await wait(500);
    await ui.hand('a', '✋', 0.6, 0.85, true, true); await wait(60); await ui.hand('a', '✋', 0.6, 0.2);
    await p.click('[data-effect="spotlight"]'); await wait(450); await p.keyboard.press('i'); await wait(2800);
    await ui.cap('Start a store effect', 'Window display: pinch again. Light show: raise both hands.');
    await ui.hand('a', '✋', 0.6, 0.85, false); await wait(300);
    await ui.hand('a', '✋', 0.32, 0.85, true, true); await ui.hand('b', '✋', 0.68, 0.85, true, true); await wait(60);
    await ui.hand('a', '✋', 0.38, 0.18); await ui.hand('b', '✋', 0.62, 0.18);
    await p.click('[data-effect="light_show"]'); await wait(450); await p.keyboard.press('b'); await wait(3000);
    await reset();
    await ui.cap('Shopping with a partner?', 'Effects start only when you both do the same gesture within one second.'); await wait(3600);
  },
  async remove() {
    await ui.badge('6 / 6'); await ui.cap('Take an item off', 'Pinch the item on your face and drag it back to the shelf.');
    const top = [0.5, 0.27];
    await glide(0.5, 0.75, top[0], top[1], 0.2, 900, '✋'); await wait(300);
    await simHand(top[0], top[1], 0.01); await ui.hand('a', '🤏', ...page(...top).map((v, i) => v + (i ? 0.06 : 0.02)), true, true); await wait(400);
    await glide(top[0], top[1], h1x, 0.55, 0.01, 1100, '🤏'); await simHand(h1x, 0.55, 0.2); await wait(1400);
    await reset(); await wait(500);
  },
  async end() {
    await ui.badge(''); await ui.cap('', '');
    await ui.card(`<h1>You have 5 minutes</h1><p>Browse, try things on and enjoy the store.</p><p>The store ends on its own when time is up.</p>`);
    await wait(4200);
  },
};

const names = ONLY.length ? ONLY : Object.keys(scenes);
const results = {};
for (const name of Object.keys(scenes)) {
  if (!names.includes(name)) { continue; }
  const done = await capture(`${OUT}/${name}`);
  await scenes[name]();
  results[name] = await done();
  console.log(name, results[name]);
}
await b.close();
