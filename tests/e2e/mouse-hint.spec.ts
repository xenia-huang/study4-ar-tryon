import { readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { chromium, expect, test, type Page } from '@playwright/test';

// "Use your hands, not the mouse": start step and store hint on IH/IL/JH-EN/JL (JH bilingual unchanged). Sheets and the entry receiver are mocked
// or blocked here, so nothing reaches the real Sheets.
const key = JSON.parse(readFileSync('config/local.json', 'utf8')).researcherKey as string;
const STEP = 'Use hand gestures in front of the camera, not your mouse.';
const HINT = 'Use your hand, not the mouse.';
const shots = 'docs/screenshots';

/** A real mouse click at the middle of the element, on whatever the page shows on top there. */
async function mouseAt(page: Page, selector: string, dx = 0.5, dy = 0.5): Promise<string> {
  const box = await page.locator(selector).filter({ visible: true }).first().boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  const x = box.x + box.width * dx;
  const y = box.y + box.height * dy;
  const top = await page.evaluate(([px, py]) => {
    const el = document.elementFromPoint(px, py);
    return el ? `${el.tagName.toLowerCase()}.${el.className}` : 'none';
  }, [x, y]);
  await page.mouse.click(x, y);
  return top;
}

test.beforeAll(async () => {
  await mkdir(shots, { recursive: true });
});

async function quietConfig(page: Page, sheetPosts: string[]): Promise<void> {
  await page.route(/config\/session\.json/, async (route) => {
    const response = await route.fetch();
    const json = await response.json();
    delete json.accessKeySha256;
    json.tutorialSkipMs = 1500;
    json.tutorialHelpMs = 1000;
    await route.fulfill({ response, json });
  });
  await page.route(/script\.google\.com/, async (route) => {
    if (route.request().method() === 'POST') sheetPosts.push(route.request().postData() ?? '');
    await route.abort();
  });
}

test('solo and duo entry pages list the new step third', async ({ page }) => {
  const posts: string[] = [];
  await quietConfig(page, posts);
  await page.goto('/solo.html?k=x');
  const steps = page.locator('.consent-steps li');
  await expect(steps.nth(2)).toHaveText(STEP);
  await expect(steps).toHaveCount(6);
  await page.screenshot({ path: `${shots}/mouse-hint-solo-entry.png` });
  await page.goto('/duo.html?k=x');
  const duoSteps = page.locator('.consent-steps li');
  await expect(duoSteps.nth(2)).toHaveText(STEP);
  await expect(duoSteps).toHaveCount(6);
  await page.screenshot({ path: `${shots}/mouse-hint-duo-entry.png` });
  expect(posts).toEqual([]);
});

for (const cond of ['IH', 'IL', 'JH-EN', 'JL'] as const) {
  test(`${cond}: start step, then a mouse click in the store shows the hint without blocking or logging`, async () => {
    test.setTimeout(180000);
    const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console: ${msg.text()}`); });
    const posts: string[] = [];
    try {
      await quietConfig(page, posts);
      await page.goto(`/?pid=mousehint-${cond}&cond=${cond}&key=${key}&facecheck=skip&stableMs=150&storeMs=120000${cond.startsWith('J') ? '&partner=scripted' : ''}`);
      await expect(page.locator('.consent-steps li').nth(2)).toHaveText(STEP);
      await page.screenshot({ path: `${shots}/mouse-hint-consent-${cond}.png` });
      await page.locator('#connect-id').fill(`CLAUDE_TEST_MOUSE_${cond}`);
      await page.locator('#allow').click();
      await expect(page.locator('#webcam-next')).toBeEnabled({ timeout: 30000 });
      await page.locator('#webcam-next').click();
      // Video tutorial: end the video, then Continue. Gesture practice: wait for "Continue anyway".
      const deadline = Date.now() + 90000;
      while (Date.now() < deadline) {
        const phase = await page.locator('[data-phase]').first().getAttribute('data-phase').catch(() => null);
        if (phase === 'store') break;
        if (phase === 'tutorial_video') {
          await page.evaluate(() => document.querySelector('video[data-tutorial-video]')?.dispatchEvent(new Event('ended')));
          if (await page.locator('#tutorial-video-next').isEnabled().catch(() => false)) await page.locator('#tutorial-video-next').click();
        }
        for (const id of ['#tutorial-skip', '#tutorial-next', '#enter-store']) {
          const button = page.locator(id);
          if (await button.isVisible().catch(() => false) && await button.isEnabled().catch(() => false)) await button.click().catch(() => undefined);
        }
        await page.waitForTimeout(500);
      }
      await expect(page.locator('[data-phase="store"]')).toBeVisible();
      console.log(`${cond} in store`);
      const hint = page.locator('[data-mouse-hint]');
      await expect(hint).toBeHidden();

      const eventsBefore = await page.evaluate(() => (window as unknown as { __live: { events: () => { type: string }[] } }).__live.events().length);
      // A click the app makes itself (a pinch pressing a button) is not a mouse: no hint.
      await page.evaluate(() => document.querySelector<HTMLElement>('[data-rail="sunglasses"] .item')?.click());
      await page.waitForTimeout(300);
      await expect(hint).toBeHidden();
      // A working button, when one is on screen, gets no hint either.
      const button = page.locator('#clip-btn, [data-mic], #finish-store').filter({ visible: true }).first();
      if (await button.count()) {
        console.log(`${cond} button click top:`, await mouseAt(page, '#clip-btn, [data-mic], #finish-store'));
        await page.waitForTimeout(300);
        await expect(hint).toBeHidden();
        // Finish shopping opens the end dialog: a click there gets no hint, and Cancel goes back to the store.
        if (await page.locator('[data-confirm-end]').count()) {
          console.log(`${cond} dialog click top:`, await mouseAt(page, '.confirm-card', 0.5, 0.2));
          await page.waitForTimeout(300);
          await expect(hint).toBeHidden();
          await mouseAt(page, '#finish-cancel');
          await expect(page.locator('[data-confirm-end]')).toHaveCount(0);
        }
      } else console.log(`${cond} no working button on screen to click`);
      // Mouse on a product: hint shows, nothing is tried on.
      console.log(`${cond} item click top:`, await mouseAt(page, '[data-rail="sunglasses"] .item'));
      await expect(hint).toBeVisible();
      await expect(hint).toHaveText(HINT);
      await expect(page.locator('.item.is-worn')).toHaveCount(0);
      // The CI runner is slow (the tracker uses the CPU), so the 2.5 s may already be over. Show the note again
      // for the drawing check and the picture, then hide it.
      await hint.evaluate((el) => { (el as HTMLElement).hidden = false; });
      // The note is on top where it is drawn (not covered by the mirror or the rails).
      const onTop = await hint.evaluate((el) => {
        const r = el.getBoundingClientRect();
        // Hit testing skips pointer-events: none, so let it be hit for this one look.
        (el as HTMLElement).style.pointerEvents = 'auto';
        const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        (el as HTMLElement).style.pointerEvents = '';
        return { box: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], top: top === el || el.contains(top), style: getComputedStyle(el).display };
      });
      console.log(`${cond} hint box:`, JSON.stringify(onTop));
      expect(onTop.top).toBe(true);
      await page.screenshot({ path: `${shots}/mouse-hint-store-${cond}.png` });
      await hint.evaluate((el) => { (el as HTMLElement).hidden = true; });
      // The note lets clicks through (pointer-events: none) and goes away by itself.
      expect(await hint.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
      await expect(hint).toBeHidden({ timeout: 4000 });
      // Mouse on the mirror and on an effect: hint again.
      console.log(`${cond} mirror click top:`, await mouseAt(page, '.mirror', 0.5, 0.35));
      await expect(hint).toBeVisible();
      await expect(hint).toBeHidden({ timeout: 4000 });
      await expect(hint).toBeHidden({ timeout: 4000 });
      const effect = page.locator('[data-effect]').filter({ visible: true });
      if (await effect.count()) {
        console.log(`${cond} effect click top:`, await mouseAt(page, '[data-effect]'));
        await expect(hint).toBeVisible();
        await expect(hint).toBeHidden({ timeout: 4000 });
      } else console.log(`${cond} no effect button on screen`);
      // Duo store: a mouse click on an emoji shows the hint too.
      const emoji = page.locator('[data-emoji]').filter({ visible: true });
      if (await emoji.count()) {
        console.log(`${cond} emoji click top:`, await mouseAt(page, '[data-emoji]'));
        await expect(hint).toBeVisible();
      } else console.log(`${cond} no emoji button on screen`);
      const newTypes = await page.evaluate((from) => (window as unknown as { __live: { events: () => { type: string }[] } }).__live.events().slice(from).map((e) => e.type), eventsBefore);
      console.log(`${cond} events logged during the clicks:`, JSON.stringify(newTypes));
      expect(newTypes.filter((type) => /mouse|hint/i.test(type))).toEqual([]);
      console.log(`${cond} Sheets POSTs during the test: ${posts.length}`);
      for (const body of posts) console.log(`${cond} POST keys:`, Object.keys(JSON.parse(body || '{}')).join(','));
      console.log(`${cond} console errors:`, JSON.stringify(errors));
    } finally {
      await browser.close();
    }
  });
}

test('JH (bilingual) start page has no extra step and no hint element', async ({ page }) => {
  const posts: string[] = [];
  await quietConfig(page, posts);
  await page.goto(`/?pid=mousehint-jh&cond=JH&key=${key}&sim=1&partner=scripted`);
  await expect(page.locator('.consent-steps li')).toHaveCount(5);
  await expect(page.locator('.consent-steps')).not.toContainText('not your mouse');
});
