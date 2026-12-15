// Renders the tutorial title card exactly as film.mjs styles it, for the old and new store names.
import { chromium } from 'playwright';
const out = process.argv[2];
const css = `html,body{margin:0;background:#000}
#demo { position: fixed; inset: 0; font-family: Inter, "Noto Sans", system-ui, sans-serif; }
#demo .dcard .zh { font-family: "Noto Sans CJK TC", "Noto Sans TC", sans-serif; color: #8a5a32; }
#demo .dcard { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; box-sizing: border-box; margin: 0; max-width: none; display: grid; place-content: center; text-align: center; background: linear-gradient(160deg, #f7efe4, #e9d9c3); color: #2b2622; }
#demo .dcard h1 { font-size: 54px; margin: 0 0 14px; font-weight: 800; }
#demo .dcard p { font-size: 24px; margin: 6px 0; color: #5a4d42; }
#demo .dcard .row { margin-top: 26px; font-size: 64px; display: flex; justify-content: center; gap: 40px; }`;
const card = (name, zh) => `<h1>Welcome to ${name}</h1><p>You shop with your hands in front of the camera.</p><p>No mouse or keyboard needed.</p>${zh ? `<p class="zh">歡迎來到 ${name}：在鏡頭前用雙手購物，不需要滑鼠或鍵盤。</p>` : ''}<div class="row">✋ 🤏 🙌</div>`;
const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
for (const [name, tag] of [['Studio Store', 'old'], ['AR Store', 'new']]) for (const zh of [false, true]) {
  await p.setContent(`<style>${css}</style><div id="demo"><div class="dcard">${card(name, zh)}</div></div>`);
  await p.evaluate(() => document.fonts.ready);
  await p.waitForTimeout(300);
  await p.screenshot({ path: `${out}/card_${tag}_${zh ? 'zh' : 'en'}.png` });
}
await b.close();
