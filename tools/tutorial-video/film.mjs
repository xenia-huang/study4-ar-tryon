// Films the Studio Store gesture tutorial from the app's sim mode (the dummy is the sim figure).
// Usage: node film.mjs <outDir> [sceneName ...]   (no names = all scenes)
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'fs';

const OUT = process.argv[2] || process.env.FR || '/home/claude/video/frames';
const ONLY = process.argv.slice(3);
const W = 1280, H = 720;

const JOINT = process.env.MODE === 'joint';
// The individual sites (IH, IL) are English only, so the individual video carries no Chinese.
// LANG_EN=1 with MODE=joint films the English joint video for JH-EN (English captions, hold cue built in).
const EN_ONLY = !JOINT || process.env.LANG_EN === '1';
const JOINT_COND = EN_ONLY ? 'JH-EN' : 'JH';
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: W, height: H } });
// The film does not need highlight recording; MediaRecorder off keeps the frame rate up.
await ctx.addInitScript(() => { window.MediaRecorder = undefined; });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('err:', e.message));
const BASE = 'http://127.0.0.1:4173/?key=testkey123&sim=1&stableMs=200&storeMs=900000';
const ROOM = `demo${Date.now() % 100000}`;
await p.goto(JOINT ? `${BASE}&pid=DEMO&cond=${JOINT_COND}&partner=live&signal=local&room=${ROOM}` : `${BASE}&pid=DEMO&cond=IH`);
// Swipe-to-browse was removed from the study, so the videos skip it.
const BADGE = JOINT
  ? { pinch: '1 / 7', color: '2 / 7', light: '3 / 7', partner: '4 / 7', effects: '4 / 7', remove: '5 / 7', mic: '6 / 7', emoji: '7 / 7' }
  : { pinch: '1 / 5', color: '2 / 5', light: '3 / 5', effects: '4 / 5', remove: '5 / 5' };
async function enterStore(p) {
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
}
await enterStore(p);
let q = null;
if (JOINT) {
  // The partner joins from a second tab through the share link (same browser, local signaling).
  q = await ctx.newPage();
  await q.goto(`${BASE}&pid=DEMO-b&cond=${JOINT_COND}&partner=live&signal=local&room=${ROOM}`);
  await enterStore(q);
  await p.waitForFunction(() => !document.querySelector('[data-live-share]') || document.querySelector('[data-live-share]').hidden || !document.querySelector('[data-live-share]').offsetParent, null, { timeout: 30000 }).catch(() => console.log('still waiting for partner'));
}
await p.bringToFront();
await p.waitForTimeout(800);

// Overlay: captions, step badge, animated hand, title cards.
await p.addStyleTag({ content: `
  .sim-badge, .hud-bar, .toast-hint, [data-hint] { display: none !important; }
  #demo { position: fixed; inset: 0; pointer-events: none; z-index: 99999; font-family: Inter, "Noto Sans", system-ui, sans-serif; }
  #demo .cap { display: none !important; position: absolute; left: 50%; bottom: 26px; transform: translateX(-50%); width: 640px; box-sizing: border-box; background: rgba(28, 24, 21, 0.86); color: #fff; border-radius: 18px; padding: 14px 22px 16px; text-align: center; transition: opacity .35s; }
  #demo .cap h2 { margin: 0; font-size: 36px; font-weight: 800; letter-spacing: .2px; }
  #demo .cap h2 small { font-family: "Noto Sans CJK TC", "Noto Sans TC", sans-serif; font-size: 32px; font-weight: 700; margin-left: 14px; color: #ffd9b0; }
  #demo .cap p { margin: 6px 0 0; font-size: 23px; color: #f3e7d8; line-height: 1.3; }
  #demo .cap p.zh { font-family: "Noto Sans CJK TC", "Noto Sans TC", sans-serif; font-size: 23px; color: #ffd9b0; margin-top: 3px; }
  #demo .dcard .zh { font-family: "Noto Sans CJK TC", "Noto Sans TC", sans-serif; color: #8a5a32; }
  #demo .badge { position: absolute; left: 24px; top: 20px; background: #c76b2a; color: #fff; font-weight: 800; font-size: 18px; border-radius: 999px; padding: 6px 14px; transition: opacity .35s; }
  #demo .hand { position: absolute; font-size: 92px; line-height: 1; transform: translate(-50%, -50%); transition: left .7s ease-in-out, top .7s ease-in-out, opacity .3s; filter: drop-shadow(0 6px 10px rgba(0,0,0,.35)); }
  #demo .dcard { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; box-sizing: border-box; margin: 0; max-width: none; display: grid; place-content: center; text-align: center; background: linear-gradient(160deg, #f7efe4, #e9d9c3); color: #2b2622; transition: opacity .5s; }
  #demo .dcard h1 { font-size: 54px; margin: 0 0 14px; font-weight: 800; }
  #demo .dcard p { font-size: 24px; margin: 6px 0; color: #5a4d42; }
  #demo .dcard .row { margin-top: 26px; font-size: 64px; display: flex; justify-content: center; gap: 40px; }
  #demo .holdcue { position: absolute; left: 50%; bottom: 22px; transform: translateX(-50%); margin: 0; background: rgba(224, 138, 60, 0.95); color: #fff; font-weight: 800; font-size: 34px; border-radius: 999px; padding: 10px 32px; white-space: nowrap; box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25); transition: opacity .3s; }
  #demo .hide { opacity: 0; }
` });
await p.evaluate(() => {
  const d = document.createElement('div');
  d.id = 'demo';
  d.innerHTML = '<div class="badge hide"></div><div class="cap hide"><h2></h2><p class="en"></p><p class="zh"></p></div><div class="hand hand-a hide">✋</div><div class="hand hand-b hide">✋</div><p class="holdcue hide">Hold your hand up for 1 second</p><div class="dcard hide"></div>';
  document.body.appendChild(d);
});
const captions = {};
let currentScene = '';
const ui = {
  cap: (title, text, zhTitle = '', zhText = '') => (EN_ONLY && (zhTitle = '', zhText = ''), title && !captions[currentScene] ? (captions[currentScene] = { title, text, zhTitle, zhText }) : null, p.evaluate(([t, x, zt, zx]) => {
    const c = document.querySelector('#demo .cap');
    c.querySelector('h2').innerHTML = '';
    c.querySelector('h2').append(t);
    if (zt) { const sm = document.createElement('small'); sm.textContent = zt; c.querySelector('h2').append(sm); }
    c.querySelector('p.en').textContent = x; c.querySelector('p.zh').textContent = zx; c.classList.toggle('hide', !t);
  }, [title, text, zhTitle, zhText])),
  // The English videos carry the "hold 1 second" cue themselves (the site overlays it only on the bilingual joint video).
  holdCue: (on) => p.evaluate((o) => document.querySelector('#demo .holdcue').classList.toggle('hide', !o), on && EN_ONLY),
  badge: (text) => p.evaluate((t) => { const e = document.querySelector('#demo .badge'); e.textContent = t; e.classList.toggle('hide', !t); }, text),
  hand: (which, emoji, x, y, show = true, instant = false) => p.evaluate(([w, em, x, y, s, inst]) => {
    const e = document.querySelector(`#demo .hand-${w}`);
    if (inst) e.style.transition = 'none';
    e.textContent = em; e.style.left = `${x * 100}%`; e.style.top = `${y * 100}%`; e.classList.toggle('hide', !s);
    if (inst) { void e.offsetWidth; e.style.transition = ''; }
  }, [which, emoji, x, y, show, instant]),
  card: (html) => (EN_ONLY && (html = html.replace(/<p class="zh">[^<]*<\/p>/g, '')), p.evaluate((h) => { const e = document.querySelector('#demo .dcard'); if (h) e.innerHTML = h; e.classList.toggle('hide', !h); }, html)),
};
const st = await p.locator('.store').boundingBox();
const norm = async (sel) => { const bb = await p.locator(sel).boundingBox(); return [(bb.x + bb.width / 2 - st.x) / st.width, (bb.y + bb.height / 2 - st.y) / st.height]; };
const page = (x, y) => [(st.x + x * st.width) / W, (st.y + y * st.height) / H];
const simHand = (x, y, pinch) => p.evaluate(([x, y, pi]) => window.__study4.setHand(x == null ? null : { rawX: 1 - x, rawY: y, pinch: pi }), [x, y, pinch]);
const wait = (ms) => p.waitForTimeout(ms);
/** Moves the real sim hand (cursor) and the drawn hand together. */
let HOFF = [0.02, 0.06];
async function glide(x0, y0, x1, y1, pinch, ms, emoji) {
  const n = Math.max(1, Math.round(ms / 40));
  for (let i = 0; i <= n; i++) {
    const t = i / n, e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    const x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e;
    await simHand(x, y, pinch);
    const [hx, hy] = page(x, y);
    await ui.hand('a', emoji, hx + HOFF[0], hy + HOFF[1], true, true);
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
const FACE = [0.5, 0.515];
const reset = async () => { await ui.hand('a', '✋', 0, 0, false, true); await ui.hand('b', '✋', 0, 0, false, true); await simHand(null); };

const scenes = {
  async title() {
    await ui.card(`<h1>Welcome to Studio Store</h1><p>You shop with your hands in front of the camera.</p><p>No mouse or keyboard needed.</p><p class="zh">歡迎來到 Studio Store：在鏡頭前用雙手購物，不需要滑鼠或鍵盤。</p><div class="row">✋ 🤏 🙌</div>`);
    await wait(4200);
  },
  async swipe() {
    await ui.card(''); await ui.badge(BADGE.swipe); await ui.cap('Swipe to browse', 'Move an open hand left or right. The highlight moves to the next product.', '揮手瀏覽', '張開手掌左右揮動，選取框會移到下一個商品。');
    for (let k = 0; k < 2; k++) {
      await glide(0.62, 0.62, 0.38, 0.62, 0.2, 700, '✋'); await p.keyboard.press('ArrowRight'); await wait(500);
      await glide(0.38, 0.62, 0.62, 0.62, 0.2, 700, '✋'); await p.keyboard.press('ArrowRight'); await wait(500);
    }
    await reset(); await wait(500);
  },
  async pinch() {
    await ui.card(''); await ui.badge(BADGE.pinch); await ui.cap('Pinch to try on', 'Point at a product, pinch your thumb and index finger, and bring it to your face.', '捏取試戴', '手指對準商品，拇指和食指捏住，拖到臉上就能試戴。');
    for (const [x, y] of [[g0x, g0y], [h1x, h1y]]) {
      await glide(0.5, 0.75, x, y, 0.2, 900, '✋'); await wait(350);
      await simHand(x, y, 0.01); await ui.hand('a', '🤏', ...page(x, y).map((v, i) => v + (i ? 0.06 : 0.02)), true, true); await wait(450);
      await glide(x, y, FACE[0], FACE[1], 0.01, 1000, '🤏'); await wait(250);
      await simHand(FACE[0], FACE[1], 0.2); await ui.hand('a', '✋', ...page(FACE[0], FACE[1]).map((v, i) => v + (i ? 0.06 : 0.02)), true, true); await wait(900);
    }
    await reset(); await wait(600);
  },
  async color() {
    await ui.badge(BADGE.color); await ui.cap('Raise one hand to change color', 'Left hand above your head: sunglasses color. Right hand: hat color.', '舉單手換顏色', '舉左手換墨鏡顏色，舉右手換帽子顏色。');
    await ui.holdCue(true);
    for (let k = 0; k < 2; k++) {
      await ui.hand('a', '✋', 0.3, 0.85, true, true); await wait(120); await ui.hand('a', '✋', 0.4, 0.26); await wait(700); await p.keyboard.press('u'); await wait(700);
      await ui.hand('a', '✋', 0.3, 0.85, false); await wait(400);
      await ui.hand('b', '✋', 0.7, 0.85, true, true); await wait(120); await ui.hand('b', '✋', 0.6, 0.26); await wait(700); await p.keyboard.press('i'); await wait(700);
      await ui.hand('b', '✋', 0.7, 0.85, false); await wait(400);
    }
    await reset(); await wait(300); await ui.holdCue(false);
  },
  async light() {
    await ui.badge(BADGE.light); await ui.cap('Raise both hands to change the light', 'Both hands above your head. Each raise switches to the next light.', '舉雙手換燈光', '雙手舉過頭，每舉一次換下一種燈光。');
    for (let k = 0; k < 3; k++) {
      await ui.hand('a', '✋', 0.32, 0.85, true, true); await ui.hand('b', '✋', 0.68, 0.85, true, true); await wait(120);
      await ui.hand('a', '✋', 0.4, 0.24); await ui.hand('b', '✋', 0.6, 0.24); await wait(750); await p.keyboard.press('b'); await wait(800);
      await ui.hand('a', '✋', 0.32, 0.85, false); await ui.hand('b', '✋', 0.68, 0.85, false); await wait(450);
    }
    await reset(); await wait(300);
  },
  // Joint version only: placed before the effects demo.
  async partner() {
    await ui.badge(BADGE.partner);
    await ui.cap('Shopping with a partner?', 'You both pinch the same effect within 4 seconds to start it.', '和同伴一起逛？', '兩個人要在 4 秒內捏同一個特效，才會一起啟動。'); await wait(4500);
  },  async effects() {
    await ui.badge(BADGE.effects);
    if (JOINT) await ui.cap('Pinch an effect together', 'You pinch an effect, your partner pinches the same one within 4 seconds.', '一起捏特效', '你捏一個特效，同伴在 4 秒內也捏同一個，特效就啟動。');
    else await ui.cap('Pinch an effect to start it', 'Pinch Spotlight, Window display or Light show at the top.', '捏特效就啟動', '在畫面上方捏一下 Spotlight、Window display 或 Light show。');
    // The hand starts at the middle of the screen and moves straight up to the effects.
    let from = [0.5, 0.45];
    const pinchAt = async (fx, partnerToo) => {
      const [ex, ey] = await norm(`[data-effect="${fx}"]`);
      await glide(from[0], from[1], ex, ey, 0.2, 450, '✋'); await wait(150);
      await ui.hand('a', '🤏', ...page(ex, ey).map((v, i) => v + (i ? 0.06 : 0.02)), true, true);
      await p.click(`[data-effect="${fx}"]`); await simHand(null);
      if (JOINT && partnerToo) { await wait(800); await q.click(`[data-effect="${fx}"]`, { force: true }); }
      from = [ex, ey];
    };
    for (const fx of ['spotlight', 'window_display', 'light_show']) {
      await pinchAt(fx, true); await wait(2200);
      await ui.hand('a', '✋', ...page(...from).map((v, i) => v + (i ? 0.06 : 0.02)), true, true);
    }
    await wait(1000);
    await ui.cap('Pinch it again to stop', 'Pinch the playing effect once more and it stops. Pinch another effect to switch.', '再捏一次就停止', '特效播放時再捏一次就會停止；捏另一個特效就直接換過去。');
    await wait(1200);
    await pinchAt('light_show', false); await wait(1800);
    await ui.hand('a', '✋', 0, 0, false, true);
    await reset(); await wait(300);
  },

  async remove() {
    await ui.badge(BADGE.remove); await ui.cap('Take an item off', 'Pinch the item on your face and drag it back to the shelf.', '拿掉商品', '捏住臉上的商品，拖回貨架就拿掉了。');
    const top = [0.5, 0.37];
    await glide(0.5, 0.75, top[0], top[1], 0.2, 900, '✋'); await wait(300);
    await simHand(top[0], top[1], 0.01); await ui.hand('a', '🤏', ...page(...top).map((v, i) => v + (i ? 0.06 : 0.02)), true, true); await wait(400);
    await glide(top[0], top[1], h1x, 0.55, 0.01, 1100, '🤏'); await simHand(h1x, 0.55, 0.2); await wait(1400);
    await reset(); await wait(500);
  },
  // Joint version only: talking and emoji.
  async mic() {
    await ui.badge(BADGE.mic); await ui.cap('Talk with your partner', 'Your partner is in the window at the top right. Pinch Mic on / Mic off to turn your microphone on or off.', '和同伴說話', '右上角視窗是你的同伴，可以直接對話。捏 Mic on / Mic off 開關麥克風。');
    const [mx, my] = await norm('[data-mic]');
    HOFF = [0.05, 0.1];
    await glide(0.5, 0.75, mx, my, 0.2, 1100, '✋'); await wait(500);
    for (let k = 0; k < 2; k++) {
      await ui.hand('a', '🤏', ...page(mx, my).map((v, i) => v + HOFF[i]), true, true);
      await p.click('[data-mic]'); await wait(1600);
      await ui.hand('a', '✋', ...page(mx, my).map((v, i) => v + HOFF[i]), true, true); await wait(500);
    }
    HOFF = [0.02, 0.06]; await reset(); await wait(500);
  },
  async emoji() {
    await ui.badge(BADGE.emoji); await ui.cap('Send an emoji', 'Pinch an emoji at the bottom right. It pops up for you and your partner.', '傳送表情符號', '捏右下角的表情符號，你和同伴的畫面都會跳出來。');
    HOFF = [-0.01, -0.09];
    for (const n of [0, 1, 3]) {
      const sel = `[data-emoji] >> nth=${n}`;
      const [ex, ey] = await norm(sel);
      await glide(0.62, 0.7, ex, ey, 0.2, 800, '✋'); await wait(250);
      await ui.hand('a', '🤏', ...page(ex, ey).map((v, i) => v + HOFF[i]), true, true);
      await p.click(sel); await simHand(null); await wait(1300);
      await ui.hand('a', '✋', 0, 0, false, true);
    }
    await wait(300); await q.click('[data-emoji] >> nth=2', { force: true }); await wait(1800);
    HOFF = [0.02, 0.06]; await reset(); await wait(300);
  },
  async end() {
    await ui.badge(''); await ui.cap('', '');
    await ui.card(`<h1>You have 5 minutes</h1><p>Browse, try things on and enjoy the store.</p><p>The store ends on its own when time is up.</p><p class="zh">你有 5 分鐘可以瀏覽、試戴、享受商店，時間到會自動結束。</p>`);
    await wait(4200);
  },
};

const names = ONLY.length ? ONLY : Object.keys(scenes).filter((n) => n !== 'swipe' && (JOINT || !['partner', 'mic', 'emoji'].includes(n)));
const results = {};
for (const name of Object.keys(scenes)) {
  if (!names.includes(name)) { continue; }
  currentScene = name;
  const done = await capture(`${OUT}/${name}`);
  await scenes[name]();
  results[name] = await done();
  console.log(name, results[name]);
}
writeFileSync(`${OUT}/captions.json`, JSON.stringify(captions, null, 2));
await b.close();
