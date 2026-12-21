import { readFileSync, writeFileSync } from 'node:fs';

declare global {
  interface Window {
    __study4: {
      setHand: (hand: { rawX: number; rawY: number; pinch: number } | null) => void;
      partnerGesture: (gesture: 'swipe' | 'pinch' | 'one_hand' | 'two_hands') => void;
      events: () => { type: string; name?: string; source?: string; heard?: boolean; partner_mode?: string }[];
    };
  }
}
import { mkdir } from 'node:fs/promises';
import { chromium, expect, test, type Page } from '@playwright/test';

const key = JSON.parse(readFileSync('config/local.json', 'utf8')).researcherKey as string;
const shots = 'docs/screenshots';

function url(query: Record<string, string>): string {
  const params = new URLSearchParams({ key, sim: '1', stableMs: '150', handoffMs: '60000', facecheck: 'skip', ...query });
  return `/?${params.toString()}`;
}

async function practice(page: Page): Promise<void> {
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await expect(page.locator('[data-phase="tutorial"]')).toBeVisible();
  await finishGestureTutorial(page);
  await expect(page.locator('#tutorial-next')).toBeEnabled();
  await page.locator('#tutorial-next').click();
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-phase="store"]')).toBeVisible();
}

test.beforeAll(async () => {
  await mkdir(shots, { recursive: true });
});

test('tutorial, joint store, individual store, effects, and handoff', async ({ page }) => {
  await page.goto(url({ pid: 'shot-joint', cond: 'JH', storeMs: '300000' }));
  await expect(page.locator('.brand').first()).toHaveText('AR Store');
  await page.screenshot({ path: `${shots}/01-consent.png` });
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await expect(page.locator('[data-step-title]')).toContainText('Swipe');
  await expect(page.locator('[data-rail="sunglasses"] .item')).toHaveCount(6);
  await expect(page.locator('[data-rail="hats"] .item')).toHaveCount(6);
  await expect(page.locator('[data-effect-cues]')).toContainText('Spotlight');
  await expect(page.locator('[data-effect-cues]')).toContainText('Window display');
  await expect(page.locator('[data-effect-cues]')).toContainText('Light show');
  await expect(page.locator('.partner')).toBeVisible();
  await expect(page.locator('.emoji')).toHaveCount(4);
  await expect(page.locator('.mirror')).toBeVisible();
  await page.screenshot({ path: `${shots}/02-tutorial.png` });
  await finishGestureTutorial(page);
  await expect(page.locator('.item.is-worn')).toHaveCount(1);
  await expect(page.locator('[data-look]')).not.toContainText('Nothing yet');
  await page.locator('#tutorial-next').click();
  await page.locator('#enter-store').click();
  await expect(page.locator('.partner')).toBeVisible();
  await expect(page.locator('.emoji-bar')).toBeVisible();
  await expect(page.locator('.emoji')).toHaveCount(4);
  await expect(page.locator('[data-timer]')).toBeVisible();
  await expect(page.locator('[data-effect-cues]')).toContainText('Light show');
  await expect(page.locator('.mirror')).toBeVisible();
  await expect(page.locator('.rail[data-rail="sunglasses"]')).toBeVisible();
  await expect(page.locator('.rail[data-rail="hats"]')).toBeVisible();
  await expect(page.locator('.prompt')).toContainText('Browse the rails');
  await expect(page.locator('.sim-badge')).toBeVisible();
  await page.screenshot({ path: `${shots}/03-store-joint.png` });

  await page.goto(url({ pid: 'shot-individual', cond: 'IH', storeMs: '300000' }));
  await practice(page);
  await expect(page.locator('.partner')).toHaveCount(0);
  await expect(page.locator('.emoji-bar')).toHaveCount(0);
  await page.screenshot({ path: `${shots}/04-store-individual.png` });
  await page.keyboard.press('KeyP');
  await pinchControl(page, '[data-effect="spotlight"]');
  await releaseHand(page);
  await expect(page.locator('[data-effect="spotlight"]')).not.toHaveClass(/is-active/);
  await page.keyboard.press('KeyU');
  await expect(page.locator('.float').filter({ hasText: 'Spotlight' })).toBeVisible();
  await page.screenshot({ path: `${shots}/05-effect-spotlight.png` });
  await pinchControl(page, '[data-effect="light_show"]');
  await releaseHand(page);
  await page.keyboard.press('KeyB');
  await expect(page.locator('.float').filter({ hasText: 'Light show' })).toBeVisible();
  await page.screenshot({ path: `${shots}/06-effect-lightshow.png` });
  await page.keyboard.press('KeyE');
  await expect(page.getByRole('heading', { name: 'Save highlight clips' })).toBeVisible();
  await page.screenshot({ path: `${shots}/07-clips.png` });
  await page.locator('#confirm-clips').click();
  await expect(page.locator('.summary')).toContainText('complete');
  await expect(page.locator('#continue-survey')).toHaveCount(0);
  const log = await page.evaluate(() => sessionStorage.getItem('study4.lastLog'));
  expect(log).toBeTruthy();
  const parsed = JSON.parse(log ?? '{}') as { events: { type: string; source?: string; name?: string; delayMs?: number }[]; summary: { effectsN: number; tutok: boolean } };
  expect(parsed.summary.tutok).toBe(true);
  expect(parsed.summary.effectsN).toBeGreaterThanOrEqual(2);
  expect(parsed.events.some((event) => event.type === 'effect' && event.name === 'spotlight' && event.source === 'two_step' && event.delayMs === 0)).toBe(true);
  expect(JSON.stringify(parsed)).not.toContain('data:image');
  await page.screenshot({ path: `${shots}/08-end.png` });
});

test('JL with no try-on: no clips, no survey, a page to return the study', async ({ page }) => {
  await page.goto(url({
    pid: 'p-notry',
    cond: 'jl',
    storeMs: '2500',
    handoffMs: '400',
    return: 'https://example.com/survey?keep=1',
  }));
  await practice(page);
  if (await page.locator('[data-phase="store"]').count()) await page.keyboard.press('KeyE');
  await expect(page.locator('[data-block-reason="no_tryon"]')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('body')).toContainText('return this study');
  await expect(page.locator('#confirm-clips')).toHaveCount(0);
  await expect(page.locator('#return-blocked')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(page.url()).not.toContain('example.com');
  await page.reload();
  await expect(page.locator('[data-block-reason="no_tryon"]')).toBeVisible();
});

test('joint task redirects with the summary contract', async ({ page }) => {
  await page.goto(url({
    pid: 'p-redirect',
    cond: 'jh-en',
    storeMs: '2500',
    handoffMs: '400',
    return: 'https://example.com/survey?keep=1',
  }));
  await practice(page);
  await expect(page.locator('.partner')).toBeVisible();
  if (await page.locator('[data-phase="store"]').count()) await page.keyboard.press('KeyE');
  await page.locator('#confirm-clips').click();
  await page.waitForURL(/example\.com\/survey/);
  const landed = new URL(page.url());
  expect(landed.searchParams.get('keep')).toBe('1');
  expect(landed.searchParams.get('cond')).toBe('JH-EN');
  expect(landed.searchParams.get('status')).toBe('complete');
  expect(landed.searchParams.get('pid')).toBe('p-redirect');
  expect(landed.searchParams.get('clips')).toBe('0');
  expect(landed.searchParams.get('tracklost')).toBeTruthy();
});

test('blocks a bad condition, a phone, and a denied camera', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(`/?pid=p1&return=https%3A%2F%2Fexample.com%2Fback`);
  await expect(page.locator('h1')).toHaveText('Cannot continue');
  await expect(page.locator('#return-blocked')).toBeVisible();
  await context.close();

  const phone = await browser.newContext({
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    viewport: { width: 390, height: 844 },
  });
  const mobile = await phone.newPage();
  await mobile.goto('/?pid=p2&cond=JH&return=https%3A%2F%2Fexample.com%2Fback');
  await expect(mobile.locator('h1')).toHaveText('Cannot continue');
  await expect(mobile.getByText(/laptop or desktop/)).toBeVisible();
  await phone.close();

  const denied = await browser.newContext();
  const camera = await denied.newPage();
  await camera.goto('/?pid=p3&cond=IH&return=https%3A%2F%2Fexample.com%2Fback');
  await camera.locator('#allow').click();
  await expect(camera.getByText(/camera/i)).toBeVisible();
  await expect(camera.locator('#return-blocked')).toBeVisible();
  await denied.close();
});

test('debug page is key-gated and can load the models', async ({ page }) => {
  await page.goto('/debug.html');
  await expect(page.getByText('Researcher key')).toBeVisible();
  await page.goto('/debug.html?key=wrong-key');
  await expect(page.getByRole('heading', { name: 'This page is not available.' })).toBeVisible();
  await page.goto(`/debug.html?key=${key}`);
  await expect(page.getByRole('heading', { name: 'Researcher debug' })).toBeVisible();
  await page.locator('#check-models').click();
  await expect(page.locator('#model-status')).toContainText('loaded', { timeout: 60000 });
});

test('mirror paints the webcam instead of a flat fill', async () => {
  const camera = await chromium.launch({
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
  });
  const page = await camera.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    await page.goto('http://127.0.0.1:4173/?pid=cam1&cond=IH');
    await page.locator('#allow').click();
    await expect.poll(async () => page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('[data-mirror]');
      const video = document.querySelector<HTMLVideoElement>('video.camera');
      if (!canvas || !video || video.readyState < 2 || canvas.width < 20 || canvas.dataset.camera !== 'live') return -1;
      const ctx = canvas.getContext('2d');
      if (!ctx) return -1;
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      let min = 765;
      let max = 0;
      for (let i = 0; i < data.length; i += 16) {
        const luma = data[i] + data[i + 1] + data[i + 2];
        if (luma < min) min = luma;
        if (luma > max) max = luma;
      }
      return max - min;
    }), { timeout: 15000 }).toBeGreaterThan(40);
  } finally {
    await camera.close();
  }
});

test('store chrome stays inside laptop viewports', async ({ page }) => {
  test.setTimeout(240000);
  const sizes = [
    { screen: '1366x768', width: 1366, height: 640 },
    { screen: '1536x864', width: 1536, height: 736 },
  ];
  for (const cond of ['JH', 'IH'] as const) {
    for (const size of sizes) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(url({ pid: `fit-${cond}-${size.screen}`, cond, storeMs: '300000' }));
      await page.locator('#allow').click();
      await expect(page.locator('#webcam-next')).toBeEnabled();
      await page.locator('#webcam-next').click();
      await expect(page.locator('[data-rail="sunglasses"] .item')).toHaveCount(6);
      if (cond === 'JH' && size.screen === '1366x768') {
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('KeyP');
        await expect(page.locator('.item.is-worn')).toHaveCount(1);
        await page.screenshot({ path: `${shots}/tutorial-joint-${size.screen}-chrome.png` });
      }
      await finishGestureTutorial(page);
      await expect(page.locator('#tutorial-next')).toBeEnabled();
      await page.locator('#tutorial-next').click();
      await page.locator('#enter-store').click();
      await expect(page.locator('[data-phase="store"]')).toBeVisible();
      for (const selector of ['[data-rail="sunglasses"]', '[data-rail="hats"]', '.mirror', '.float-effects', '[data-effect-cues]', '[data-timer]', '[data-prompt]']) {
        await expectOnScreen(page, selector);
      }
      await expect(page.locator('[data-effect-cues]')).toContainText('Spotlight');
      await expect(page.locator('[data-effect-cues]')).toContainText('Window display');
      await expect(page.locator('[data-effect-cues]')).toContainText('Light show');
      if (cond === 'JH') {
        await expectOnScreen(page, '.emoji-bar');
        await expectOnScreen(page, '.partner');
        await expect(page.locator('.emoji')).toHaveCount(4);
      } else {
        await expect(page.locator('.partner')).toHaveCount(0);
        await expect(page.locator('.emoji-bar')).toHaveCount(0);
      }
      const label = cond === 'JH' ? 'joint' : 'individual';
      await page.screenshot({ path: `${shots}/store-${label}-${size.screen}-chrome.png` });
    }
  }
});

async function expectOnScreen(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).toBeTruthy();
  const vp = page.viewportSize();
  expect(vp).toBeTruthy();
  expect(box!.width).toBeGreaterThan(20);
  expect(box!.height).toBeGreaterThan(12);
  expect(box!.x).toBeGreaterThanOrEqual(-2);
  expect(box!.y).toBeGreaterThanOrEqual(-2);
  expect(box!.x + box!.width).toBeLessThanOrEqual((vp?.width ?? 0) + 2);
  expect(box!.y + box!.height).toBeLessThanOrEqual((vp?.height ?? 0) + 2);
}

test('camera continue opens practice for joint and individual', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 640 });
  for (const cond of ['JH', 'IH'] as const) {
    await page.goto(url({ pid: `cam-${cond}`, cond, storeMs: '300000' }));
    await page.locator('#allow').click();
    await expect(page.locator('#webcam-next')).toBeEnabled();
    await expect(page.locator('[data-face-state]')).toHaveText('Face detected');
    const hit = await page.evaluate(() => {
      const button = document.querySelector('#webcam-next');
      if (!(button instanceof HTMLElement)) return '';
      const rect = button.getBoundingClientRect();
      const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return top instanceof HTMLElement ? top.id : '';
    });
    expect(hit).toBe('webcam-next');
    await page.locator('#webcam-next').click();
    await expect(page.locator('[data-phase="tutorial"]')).toBeVisible();
    await expect(page.locator('[data-step-title]')).toContainText('Swipe');
    await expect(page.locator('[data-rail="sunglasses"] .item')).toHaveCount(6);
  }
});

test('grab hats, swap them, and play the three effects', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'grab-joint', cond: 'JH', storeMs: '300000' }));
  await practice(page);
  await expect(page.locator('.emoji')).toHaveCount(4);
  await expectOnScreen(page, '.emoji-bar');
  await expect(page.locator('[data-effect="spotlight"]')).toContainText('Spotlight');
  await expect(page.locator('[data-effect="window_display"]')).toContainText('Window display');
  await expect(page.locator('[data-effect="light_show"]')).toContainText('Light show');
  await page.screenshot({ path: `${shots}/store-joint-1366x640.png` });
  const firstHat = await page.locator('[data-rail="hats"] .item span').first().innerText();
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('[data-rail="hats"] .item span').first()).not.toHaveText(firstHat);
  await page.screenshot({ path: `${shots}/gesture-swipe-joint.png` });
  await pinchControl(page, '[data-effect="spotlight"]');
  await expect(page.locator('[data-arm]')).toBeVisible();
  await expect(page.locator('[data-effect="spotlight"]')).not.toHaveClass(/is-active/);
  await page.screenshot({ path: `${shots}/effect-armed-joint.png` });
  await releaseHand(page);
  await page.keyboard.press('KeyU');
  await expect(page.locator('[data-effect="spotlight"]')).toHaveClass(/is-active/);
  await expect(page.locator('[data-match]')).toHaveText('Matched');
  await page.screenshot({ path: `${shots}/effect-matched-joint.png` });
  await pinchControl(page, '[data-emoji="👍"]');
  await expect(page.locator('[data-self-emoji]')).toHaveText('👍');
  await expect(page.locator('[data-partner-emoji]')).toHaveText('👍');
  await expect(page.locator('.emoji-rise.from-self')).toBeVisible();
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${shots}/emoji-float.png` });
  await releaseHand(page);

  await page.goto(url({ pid: 'grab-individual', cond: 'IH', storeMs: '300000' }));
  await practice(page);
  await expect(page.locator('.emoji-bar')).toHaveCount(0);
  await expect(page.locator('.partner')).toHaveCount(0);
  await page.screenshot({ path: `${shots}/store-individual-1366x640.png` });
  await page.keyboard.press('KeyB');
  await expect(page.locator('.store')).toHaveAttribute('data-light', 'neutral');
  await expect(page.locator('[data-lighting]')).toHaveText('Room: Neutral');
  await page.screenshot({ path: `${shots}/gesture-light-individual.png` });

  await pinchShelf(page, 'hat-cap', 0.02);
  await expect(page.locator('[data-ghost]')).toBeVisible();
  await expect(page.locator('[data-hand]')).toBeVisible();
  await expect(page.locator('[data-ghost]')).toHaveAttribute('data-painted', 'hat-cap');
  await page.screenshot({ path: `${shots}/grab-hat-progress.png` });
  await page.evaluate(() => window.__study4.setHand({ rawX: 0.5, rawY: 0.42, pinch: 0.2 }));
  await expect(page.locator('[data-item-id="hat-cap"]')).toHaveClass(/is-worn/);
  await page.screenshot({ path: `${shots}/hat-worn.png` });

  await pinchShelf(page, 'hat-fedora', 0.02);
  await page.evaluate(() => window.__study4.setHand({ rawX: 0.5, rawY: 0.42, pinch: 0.2 }));
  await expect(page.locator('[data-item-id="hat-fedora"]')).toHaveClass(/is-worn/);
  await expect(page.locator('[data-item-id="hat-cap"]')).not.toHaveClass(/is-worn/);
  await expect(page.locator('[data-look]')).toContainText('Fedora');
  await expect(page.locator('[data-colors]')).toBeVisible();
  await expect(page.locator('.swatch')).toHaveCount(3);
  await pinchControl(page, '[data-swatch="hat-fedora|1"]');
  await expect(page.locator('[data-look]')).toContainText('Black');
  await page.screenshot({ path: `${shots}/color-swatch.png` });
  await releaseHand(page);
  await page.keyboard.press('KeyI');
  await expect(page.locator('[data-look]')).toContainText('Khaki');
  await page.screenshot({ path: `${shots}/color-raise-hand.png` });
  await page.screenshot({ path: `${shots}/hat-swapped.png` });

  await pinchControl(page, '[data-effect="spotlight"]');
  await expect(page.locator('[data-effect="spotlight"]')).toHaveClass(/is-armed/);
  await expect(page.locator('[data-effect="spotlight"]')).not.toHaveClass(/is-active/);
  await expect(page.locator('[data-effect="spotlight"] [data-effect-state]')).toHaveText('Step 2 of 2');
  await expect(page.locator('[data-arm]')).toHaveText('Step 2 of 2: raise one hand to start Spotlight');
  await expect(page.locator('[data-arm]')).not.toContainText('partner');
  await expect(page.locator('[data-arm]')).not.toContainText('armed');
  await page.screenshot({ path: `${shots}/pinch-effect.png` });
  await releaseHand(page);
  await page.keyboard.press('KeyU');
  await expect(page.locator('[data-effect="spotlight"]')).toHaveClass(/is-active/);
  await page.screenshot({ path: `${shots}/effect-spotlight-active.png` });
});

async function finishGestureTutorial(page: Page): Promise<void> {
  for (const code of ['ArrowRight', 'KeyP', 'KeyU', 'KeyB']) await page.keyboard.press(code);
  await pinchControl(page, '[data-effect="spotlight"]');
  await releaseHand(page);
  await page.keyboard.press('KeyU');
}

async function pinchControl(page: Page, selector: string): Promise<void> {
  await page.evaluate((selector) => {
    const stage = document.querySelector('.stage');
    const item = document.querySelector(selector);
    if (!(stage instanceof HTMLElement) || !(item instanceof HTMLElement)) return;
    const stageBox = stage.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    const x = (itemBox.left + itemBox.width / 2 - stageBox.left) / stageBox.width;
    const y = (itemBox.top + itemBox.height / 2 - stageBox.top) / stageBox.height;
    window.__study4.setHand({ rawX: 1 - x, rawY: y, pinch: 0.02 });
  }, selector);
}

async function releaseHand(page: Page): Promise<void> {
  await page.evaluate(() => window.__study4.setHand({ rawX: 0.5, rawY: 0.42, pinch: 0.2 }));
}

async function pinchShelf(page: Page, itemId: string, pinch: number): Promise<void> {
  await page.evaluate(({ itemId, pinch }) => {
    const stage = document.querySelector('.stage');
    const item = document.querySelector(`[data-item-id="${itemId}"]`);
    if (!(stage instanceof HTMLElement) || !(item instanceof HTMLElement)) return;
    const stageBox = stage.getBoundingClientRect();
    const itemBox = item.getBoundingClientRect();
    const x = (itemBox.left + itemBox.width / 2 - stageBox.left) / stageBox.width;
    const y = (itemBox.top + itemBox.height / 2 - stageBox.top) / stageBox.height;
    window.__study4.setHand({ rawX: 1 - x, rawY: y, pinch });
  }, { itemId, pinch });
}

test('worn overlay matches the chosen color and keeps it after a swap', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'color-face', cond: 'IH', storeMs: '300000' }));
  await practice(page);

  await pinchShelf(page, 'sunglass-aviator', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Gold');
  const gold = await sampleMirror(page, 0.3, 0.34, 0.4, 0.16);
  await page.screenshot({ path: `${shots}/worn-aviator-before.png` });

  await pinchControl(page, '[data-swatch="sunglass-aviator|1"]');
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Silver');
  const silver = await sampleMirror(page, 0.3, 0.34, 0.4, 0.16);
  expect(Math.abs(silver.b - gold.b) + Math.abs(silver.r - gold.r)).toBeGreaterThan(8);
  await page.screenshot({ path: `${shots}/worn-aviator-after.png` });

  await pinchShelf(page, 'sunglass-wayfarer', 0.02);
  await releaseHand(page);
  await expect(page.locator('[data-item-id="sunglass-wayfarer"]')).toHaveClass(/is-worn/);
  await pinchShelf(page, 'sunglass-aviator', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-item-id="sunglass-aviator"]')).toHaveClass(/is-worn/);
  await expect(page.locator('[data-look]')).toContainText('Silver');
  const silverAgain = await sampleMirror(page, 0.3, 0.34, 0.4, 0.16);
  expect(Math.abs(silverAgain.b - silver.b) + Math.abs(silverAgain.r - silver.r)).toBeLessThan(6);
  await page.screenshot({ path: `${shots}/worn-aviator-swap-back.png` });

  await pinchShelf(page, 'hat-fedora', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Gray');
  const gray = await sampleMirror(page, 0.34, 0.0, 0.32, 0.16);
  await page.screenshot({ path: `${shots}/worn-fedora-before.png` });

  await page.keyboard.press('KeyI');
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Black');
  const black = await sampleMirror(page, 0.34, 0.0, 0.32, 0.16);
  expect(black.r + black.g + black.b).toBeLessThan(gray.r + gray.g + gray.b - 12);
  await page.screenshot({ path: `${shots}/worn-fedora-after.png` });

  await pinchShelf(page, 'hat-cap', 0.02);
  await releaseHand(page);
  await pinchShelf(page, 'hat-fedora', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-item-id="hat-fedora"]')).toHaveClass(/is-worn/);
  await expect(page.locator('[data-look]')).toContainText('Black');
  const blackAgain = await sampleMirror(page, 0.34, 0.0, 0.32, 0.16);
  expect(Math.abs((blackAgain.r + blackAgain.g + blackAgain.b) - (black.r + black.g + black.b))).toBeLessThan(8);
  await page.screenshot({ path: `${shots}/worn-fedora-swap-back.png` });
});

async function frames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(undefined)));
  }));
}

async function sampleMirror(page: Page, x: number, y: number, w: number, h: number): Promise<{ r: number; g: number; b: number }> {
  return page.evaluate(({ x, y, w, h }) => {
    const canvas = document.querySelector('[data-mirror]');
    if (!(canvas instanceof HTMLCanvasElement)) return { r: 0, g: 0, b: 0 };
    const ctx = canvas.getContext('2d');
    if (!ctx) return { r: 0, g: 0, b: 0 };
    const sx = Math.floor(canvas.width * x);
    const sy = Math.floor(canvas.height * y);
    const sw = Math.floor(canvas.width * w);
    const sh = Math.floor(canvas.height * h);
    const data = ctx.getImageData(sx, sy, sw, sh).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 16) {
      const R = data[i];
      const G = data[i + 1];
      const B = data[i + 2];
      const max = Math.max(R, G, B);
      const min = Math.min(R, G, B);
      if (max - min < 12 && R > 140 && R < 220 && G > 120) continue;
      r += R;
      g += G;
      b += B;
      n += 1;
    }
    return n ? { r: r / n, g: g / n, b: b / n } : { r: 0, g: 0, b: 0 };
  }, { x, y, w, h });
}

test('new product photos show on the rails and on the face', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'photos', cond: 'IH', storeMs: '300000' }));
  await practice(page);
  await page.screenshot({ path: `${shots}/photos-rails.png` });
  await pinchShelf(page, 'sunglass-aviator', 0.02);
  await releaseHand(page);
  await pinchShelf(page, 'hat-beret', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Aviator');
  await expect(page.locator('[data-look]')).toContainText('Beret');
  await expect(page.locator('[data-look]')).toContainText('Brown');
  await page.screenshot({ path: `${shots}/photos-worn.png` });

  await pinchShelf(page, 'sunglass-square', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Black');
  const black = await sampleMirror(page, 0.3, 0.34, 0.4, 0.18);
  await page.screenshot({ path: `${shots}/photos-oversized-before.png` });
  await pinchControl(page, '[data-swatch="sunglass-square|1"]');
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-look]')).toContainText('Tortoise');
  const tortoise = await sampleMirror(page, 0.3, 0.34, 0.4, 0.18);
  expect(tortoise.r).toBeGreaterThan(black.r + 12);
  expect(tortoise.r).toBeGreaterThan(tortoise.b + 8);
  await page.screenshot({ path: `${shots}/photos-oversized-tortoise.png` });
});

test('hats sit on the crown and a worn item can be removed', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'hats', cond: 'IH', storeMs: '300000' }));
  await practice(page);
  for (const id of ['hat-fedora', 'hat-cap', 'hat-beret'] as const) {
    await pinchShelf(page, id, 0.02);
    await releaseHand(page);
    await page.evaluate(() => window.__study4.setHand(null));
    await frames(page);
    await expect(page.locator(`[data-item-id="${id}"]`)).toHaveClass(/is-worn/);
    await page.screenshot({ path: `${shots}/hat-seat-${id}.png` });
    const eyes = await sampleMirror(page, 0.36, 0.4, 0.28, 0.1);
    const crown = await sampleMirror(page, 0.4, 0.0, 0.2, 0.14);
    expect(Math.abs((crown.r + crown.g + crown.b) - (eyes.r + eyes.g + eyes.b))).toBeGreaterThan(40);
  }
  await expect(page.locator('[data-remove="hats"]')).toBeVisible();
  await page.screenshot({ path: `${shots}/remove-chip.png` });
  await pinchControl(page, '[data-remove="hats"]');
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await expect(page.locator('[data-item-id="hat-beret"]')).not.toHaveClass(/is-worn/);
  await expect(page.locator('[data-look]')).not.toContainText('Beret');
  await page.screenshot({ path: `${shots}/remove-after-chip.png` });

  await pinchShelf(page, 'hat-fedora', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await frames(page);
  await page.evaluate(() => {
    window.__study4.setHand({ rawX: 0.28, rawY: 0.1, pinch: 0.02 });
    window.__study4.setHand({ rawX: 0.92, rawY: 0.88, pinch: 0.2 });
  });
  await frames(page);
  await expect(page.locator('[data-item-id="hat-fedora"]')).not.toHaveClass(/is-worn/);
  await page.screenshot({ path: `${shots}/remove-after-drag.png` });
});

test('single-person sites show no Chinese; joint sites keep it', async ({ page }) => {
  test.setTimeout(120000);
  const cjk = /[\u3400-\u9fff]/;
  const noChinese = async (where: string) => {
    const text = (await page.locator('#app').textContent()) ?? '';
    expect(text.match(cjk), `${where}: ${text.slice(0, 200)}`).toBeNull();
  };
  for (const cond of ['IH', 'IL'] as const) {
    await page.goto(url({ pid: `en-${cond}`, cond, storeMs: '300000' }));
    await expect(page.locator('#allow')).toBeVisible();
    await noChinese(`${cond} consent`);
    await page.locator('#allow').click();
    await expect(page.locator('#webcam-next')).toBeEnabled();
    await noChinese(`${cond} camera`);
    await page.locator('#webcam-next').click();
    await expect(page.locator('[data-phase="tutorial"]')).toBeVisible();
    await noChinese(`${cond} tutorial`);
  }
  await page.goto(url({ pid: 'en-store', cond: 'IH', storeMs: '300000' }));
  await practice(page);
  await noChinese('IH store');
  await page.goto(url({ pid: 'zh-JH', cond: 'JH', storeMs: '300000' }));
  await expect(page.locator('#allow')).toBeVisible();
  expect((await page.locator('#app').textContent()) ?? '').toMatch(cjk);
});

test('individual window display is a two-step pinch with no partner language', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'ih-effect', cond: 'IH', storeMs: '300000' }));
  await practice(page);
  await page.screenshot({ path: `${shots}/ih-effect-before.png` });
  await pinchControl(page, '[data-effect="window_display"]');
  await expect(page.locator('[data-arm]')).toHaveText('Step 2 of 2: pinch again to start Window display');
  await expect(page.locator('[data-effect="window_display"] [data-step-ring]')).toBeVisible();
  await expect(page.locator('.store')).not.toContainText('Waiting for partner');
  await expect(page.locator('.store')).not.toContainText('armed');
  await expect(page.locator('[data-effect="window_display"]')).not.toHaveClass(/is-active/);
  await page.screenshot({ path: `${shots}/ih-effect-step2.png` });
  await releaseHand(page);
  await pinchControl(page, '[data-effect="window_display"]');
  await frames(page);
  await expect(page.locator('.store')).toHaveClass(/is-window/);
  const triggered = await page.evaluate(() => window.__study4.events().filter((event) => event.type === 'effect_triggered' && event.name === 'window_display'));
  expect(triggered.at(-1)?.source).toBe('two_step');
  await page.screenshot({ path: `${shots}/ih-effect-after.png` });
});

test('joint partner panel shows a readable feed', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'partner', cond: 'JH', storeMs: '300000' }));
  await practice(page);
  const box = await page.locator('.partner.pip').boundingBox();
  expect(box?.width ?? 0).toBeGreaterThanOrEqual(220);
  expect(box?.width ?? 0).toBeLessThanOrEqual(280);
  await expect(page.locator('[data-partner-canvas]')).toBeVisible();
  await expect(page.locator('[data-partner-video]')).toBeHidden();
  await pinchShelf(page, 'hat-cap', 0.02);
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand(null));
  await page.evaluate(() => window.__study4.partnerGesture('one_hand'));
  await frames(page);
  await expect(page.locator('[data-partner-stage]')).toHaveAttribute('data-pose', 'one_up');
  await page.screenshot({ path: `${shots}/partner-feed.png` });
});

async function waitEffectsClear(page: Page): Promise<void> {
  await expect.poll(async () => (await page.locator('.store').getAttribute('class')) ?? '', { timeout: 12000 }).not.toMatch(/is-spotlight|is-window|is-lightshow/);
}

async function expectTriggered(page: Page, name: string, source: string): Promise<void> {
  await expect.poll(async () => page.evaluate((effect) => {
    const hit = window.__study4.events().filter((event) => event.type === 'effect_triggered' && event.name === effect);
    return hit.at(-1)?.source ?? '';
  }, name)).toBe(source);
  await expect(page.locator('[data-debug-attempt]')).toContainText(`Triggered ${name} (${source})`);
}

/** Each effect is shot at its peak, after the previous 6.5s effect has left the mirror. */
async function playThreeEffects(page: Page, prefix: 'ih' | 'jh', source: string): Promise<void> {
  await pinchControl(page, '[data-effect="spotlight"]');
  await releaseHand(page);
  await page.keyboard.press('KeyU');
  await expect(page.locator('.store')).toHaveClass(/is-spotlight/);
  await expect(page.locator('.fx-spot')).toHaveCSS('opacity', '1');
  await expectTriggered(page, 'spotlight', source);
  await page.screenshot({ path: `${shots}/${prefix}-spotlight-playing.png` });
  await waitEffectsClear(page);

  await pinchControl(page, '[data-effect="window_display"]');
  await releaseHand(page);
  await page.evaluate(() => window.__study4.setHand({ rawX: 0.5, rawY: 0.45, pinch: 0.02 }));
  await expect(page.locator('.store')).toHaveClass(/is-window/);
  await expect(page.locator('.store')).not.toHaveClass(/is-spotlight/);
  await expect(page.locator('.fx-window')).toHaveCSS('opacity', '1');
  await expectTriggered(page, 'window_display', source);
  await page.screenshot({ path: `${shots}/${prefix}-window-playing.png` });
  await page.evaluate(() => window.__study4.setHand(null));
  await waitEffectsClear(page);

  await pinchControl(page, '[data-effect="light_show"]');
  await releaseHand(page);
  await page.keyboard.press('KeyB');
  await expect(page.locator('.store')).toHaveClass(/is-lightshow/);
  await expect(page.locator('.store')).not.toHaveClass(/is-window/);
  await expect(page.locator('.fx-lights')).toHaveCSS('opacity', '1');
  await page.waitForTimeout(500);
  await expectTriggered(page, 'light_show', source);
  await page.screenshot({ path: `${shots}/${prefix}-lightshow-playing.png` });
}

test('individual and scripted joint play all three effects', async ({ page }) => {
  test.setTimeout(180000);
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'fx-ih', cond: 'IH', debug: '1', storeMs: '300000' }));
  await expect(page.locator('[data-debug-status]')).toContainText('Mode individual');
  await practice(page);
  await playThreeEffects(page, 'ih', 'two_step');

  await page.goto(url({ pid: 'fx-jh', cond: 'JH', debug: '1', storeMs: '300000' }));
  await practice(page);
  await playThreeEffects(page, 'jh', 'joint');
  await expect(page.locator('[data-partner-stage]')).toHaveAttribute('data-show', 'light_show');
});

test('two live pages match an effect and both play it', async ({ browser }) => {
  test.setTimeout(180000);
  const room = 'ciroom7';
  const context = await browser.newContext();
  const left = await context.newPage();
  const right = await context.newPage();
  await left.setViewportSize({ width: 1366, height: 640 });
  await right.setViewportSize({ width: 1366, height: 640 });
  await left.goto(url({ pid: 'sync-a', cond: 'JH', partner: 'live', room, signal: 'local', seat: 'host', debug: '1', storeMs: '300000' }));
  await right.goto(url({ pid: 'sync-b', cond: 'JH', partner: 'live', room, signal: 'local', seat: 'guest', debug: '1', storeMs: '300000' }));
  await Promise.all([practice(left), practice(right)]);
  await expect(left.locator('[data-live-status]').first()).toHaveText('Connected');
  await expect(right.locator('[data-live-status]').first()).toHaveText('Connected');
  await expect(left.locator('[data-debug-status]')).toContainText('live connected');
  await expect(left.locator('[data-debug-status]')).toContainText('data up');
  await pinchControl(left, '[data-effect="spotlight"]');
  await left.evaluate(() => window.__study4.setHand(null));
  await expect(right.locator('[data-arm]')).toContainText('Partner chose Spotlight');
  await left.keyboard.press('KeyU');
  await right.keyboard.press('KeyU');
  await expect(left.locator('.store')).toHaveClass(/is-spotlight/);
  await expect(right.locator('.store')).toHaveClass(/is-spotlight/);
  await expectTriggered(left, 'spotlight', 'joint');
  await left.screenshot({ path: `${shots}/live-spotlight-playing.png` });
  await Promise.all([waitEffectsClear(left), waitEffectsClear(right)]);

  await pinchControl(left, '[data-effect="window_display"]');
  await left.evaluate(() => window.__study4.setHand(null));
  await expect(right.locator('[data-arm]')).toContainText('Partner chose Window display');
  await expect(right.locator('[data-arm]')).toContainText('pinch within 1 s');
  await right.keyboard.press('KeyP');
  await left.evaluate(() => window.__study4.setHand({ rawX: 0.5, rawY: 0.45, pinch: 0.02 }));
  await expect(left.locator('.store')).toHaveClass(/is-window/);
  await expect(right.locator('.store')).toHaveClass(/is-window/);
  await expectTriggered(left, 'window_display', 'joint');
  await left.screenshot({ path: `${shots}/live-window-playing.png` });
  await left.evaluate(() => window.__study4.setHand(null));
  await Promise.all([waitEffectsClear(left), waitEffectsClear(right)]);

  await pinchControl(left, '[data-effect="light_show"]');
  await left.evaluate(() => window.__study4.setHand(null));
  await expect(right.locator('[data-arm]')).toContainText('Partner chose Light show');
  await expect(right.locator('[data-arm]')).toContainText('raise both hands within 1 s');
  await expect(left.locator('[data-effect="light_show"] [data-step-ring]')).toBeVisible();
  await expect(right.locator('[data-effect="light_show"] [data-step-ring]')).toBeVisible();
  await left.keyboard.press('KeyB');
  await right.keyboard.press('KeyB');
  await expect(left.locator('.store')).toHaveClass(/is-lightshow/);
  await expect(right.locator('.store')).toHaveClass(/is-lightshow/);
  await expect(left.locator('[data-partner-stage]')).toHaveAttribute('data-show', 'light_show');
  await expect(right.locator('[data-partner-stage]')).toHaveAttribute('data-show', 'light_show');
  await left.waitForTimeout(500);
  await left.screenshot({ path: `${shots}/live-lightshow-playing.png` });
  await left.screenshot({ path: `${shots}/effect-lightshow-peak.png` });
  const matched = await left.evaluate(() => window.__study4.events().some((event) => event.type === 'effect_partner_match' && event.partner_mode === 'live' && event.name === 'light_show'));
  expect(matched).toBe(true);
  await context.close();
});

async function reachStore(page: Page): Promise<void> {
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await page.locator('#tutorial-video-next').click();
  await expect(page.locator('#enter-store')).toBeEnabled();
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-phase="store"]')).toBeVisible();
}

test('two live pages sync emoji and a shared effect both ways', async ({ browser }) => {
  test.setTimeout(120000);
  const room = 'syncroom1';
  const context = await browser.newContext();
  const left = await context.newPage();
  const right = await context.newPage();
  await left.setViewportSize({ width: 1366, height: 640 });
  await right.setViewportSize({ width: 1366, height: 640 });
  const shared = { cond: 'JH', partner: 'live', room, signal: 'local', debug: '1', storeMs: '300000' };
  await left.goto(url({ ...shared, pid: 'sync-a', seat: 'host' }));
  await right.goto(url({ ...shared, pid: 'sync-b', seat: 'guest' }));
  await expect(left.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 10000 });
  await expect(right.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 10000 });
  await Promise.all([reachStore(left), reachStore(right)]);
  await left.locator('[data-emoji]').first().click();
  await expect(right.locator('.emoji-rise.from-partner')).toBeVisible();
  await right.locator('[data-emoji]').nth(1).click();
  await expect(left.locator('.emoji-rise.from-partner')).toBeVisible();
  await left.locator('[data-effect="spotlight"]').click();
  await expect(right.locator('[data-arm]')).toContainText('Partner picked Spotlight');
  await right.locator('[data-effect="spotlight"]').click();
  await expect(left.locator('.store')).toHaveClass(/is-spotlight/);
  await expect(right.locator('.store')).toHaveClass(/is-spotlight/);
  const leftAudio = await left.evaluate(() => {
    const el = document.querySelector('[data-partner-audio]');
    return el instanceof HTMLAudioElement ? { muted: el.muted, tracks: el.srcObject instanceof MediaStream ? el.srcObject.getAudioTracks().length : 0 } : null;
  });
  expect(leftAudio === null || leftAudio.muted === false).toBe(true);
  await context.close();
});

test('fake cameras connect over PeerJS and leave Connecting', async () => {
  test.setTimeout(70000);
  const browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const room = `p${Date.now().toString(36).slice(-6)}`;
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const left = await context.newPage();
  const right = await context.newPage();
  const query = { cond: 'JH', partner: 'live', room, sim: '0', audio: 'on', debug: '1', storeMs: '60000', stableMs: '150' };
  await left.goto(`http://127.0.0.1:4173${url({ ...query, pid: 'peer-a' })}`);
  await right.goto(`http://127.0.0.1:4173${url({ ...query, pid: 'peer-b' })}`);
  for (const page of [left, right]) {
    const connect = page.locator('#connect-id');
    if (await connect.count()) await connect.fill(`peer-${page === left ? 'a' : 'b'}`);
    await page.locator('#allow').click();
  }
  await expect(left.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  await expect(right.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  await expect(left.locator('[data-debug-status]')).toContainText('data up');
  await expect(left.locator('[data-debug-status]')).toContainText('media up');
  const audio = await left.evaluate(() => {
    const el = document.querySelector('[data-partner-audio]');
    if (!(el instanceof HTMLAudioElement) || !(el.srcObject instanceof MediaStream)) return null;
    const tracks = el.srcObject.getAudioTracks();
    return { muted: el.muted, count: tracks.length, enabled: tracks.every((track) => track.enabled) };
  });
  expect(audio).not.toBeNull();
  // Still on the webcam page: the partner's voice stays silent until both are in the try-on store.
  expect(audio?.muted).toBe(true);
  expect(audio?.count).toBeGreaterThan(0);
  expect(audio?.enabled).toBe(true);
  // The on-screen camera is video-only. The microphone rides the outgoing call, reported in the debug panel.
  const sent = await right.evaluate(() => {
    const mic = document.querySelector('[data-debug-audio]')?.textContent || '';
    const rtc = document.querySelector('[data-debug-rtc]')?.textContent || '';
    const local = Number(rtc.match(/localAudio (\d+)/)?.[1] ?? '0');
    return { live: /Local mic: live enabled unmuted/.test(mic), local };
  });
  expect(sent.live).toBe(true);
  expect(sent.local).toBeGreaterThan(0);
  await expect.poll(async () => {
    const stat = await rtcStat(left);
    return stat.bytes > 0 && stat.level > 0;
  }, { timeout: 15000 }).toBe(true);
  await context.close();
  await browser.close();
});

test('live mode can mute the mic and scripted mode has none', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'mic-live', cond: 'JH', partner: 'live', room: 'micr01', signal: 'local', seat: 'host', audio: 'on', storeMs: '300000' }));
  await expect(page.locator('body')).toContainText('sent to your partner live');
  await expect(page.locator('body')).toContainText('not recorded');
  await practice(page);
  await expect(page.locator('[data-mic]')).toHaveText('Mic on');
  await page.locator('[data-mic]').click();
  await expect(page.locator('[data-mic]')).toHaveText('Mic off');
  await expect(page.locator('[data-mic]')).toHaveClass(/is-off/);
  const types = await page.evaluate(() => window.__study4.events().map((event) => event.type));
  expect(types).toContain('mic_off');
  await page.goto(url({ pid: 'mic-off', cond: 'JH', partner: 'live', room: 'micr01', signal: 'local', seat: 'host', audio: 'off', storeMs: '120000' }));
  await expect(page.locator('body')).toContainText('microphone stays off');
  await expect(page.locator('[data-mic]')).toHaveCount(0);
  await page.goto(url({ pid: 'mic-script', cond: 'JH', storeMs: '120000' }));
  await expect(page.locator('body')).toContainText('No video is uploaded');
  await expect(page.locator('body')).not.toContainText('microphone');
});

test('posts the full log when embedded', async ({ page }) => {
  await page.goto('/');
  await page.setContent(`<iframe id="frame" style="width:1440px;height:900px" src="${url({ pid: 'frame1', cond: 'IH', storeMs: '2000' }).replace(/^\//, 'http://127.0.0.1:4173/')}"></iframe>`);
  const frame = page.frameLocator('#frame');
  const payload = page.evaluate(() => new Promise((resolve) => {
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'study4-complete') resolve(event.data);
    });
  }));
  await frame.locator('#allow').click();
  await expect(frame.locator('#webcam-next')).toBeEnabled();
  await frame.locator('#webcam-next').click();
  await frame.locator('.mirror').click();
  for (const code of ['ArrowRight', 'KeyP', 'KeyU', 'KeyB']) await page.keyboard.press(code);
  await frame.locator('[data-effect="spotlight"]').click();
  await page.keyboard.press('KeyU');
  await frame.locator('#tutorial-next').click();
  await frame.locator('#enter-store').click();
  await frame.locator('.mirror').click();
  await page.keyboard.press('KeyE');
  await frame.locator('#confirm-clips').click();
  const data = await payload as { type: string; log: { events: unknown[] }; summary: { clips: number } };
  expect(data.type).toBe('study4-complete');
  expect(Array.isArray(data.log.events)).toBe(true);
  expect(data.summary.clips).toBe(0);
});

test('sunglasses and the hat follow the mirrored eye line', async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 760 });
  await page.goto(url({ pid: 'roll-face', cond: 'IH', storeMs: '120000' }));
  const rolls = await page.evaluate(async () => {
    const { faceRoll, tryOnPlacement } = await import('/src/store/mirror.ts');
    const glasses = await loadPng('/assets/products/sunglass-rectangle.png');
    const cap = await loadPng('/assets/products/hat-cap.png');
    const host = document.createElement('div');
    host.id = 'roll-board';
    host.style.cssText = 'position:fixed;inset:0;z-index:80;background:#241e1a;display:flex;gap:14px;padding:18px;align-items:center;justify-content:center';
    document.body.append(host);
    const measured: number[] = [];
    for (const degrees of [0, 10, -10]) {
      const canvas = document.createElement('canvas');
      canvas.id = degrees < 0 ? 'roll-minus10' : `roll-${degrees}`;
      canvas.width = 340;
      canvas.height = 480;
      canvas.style.cssText = 'width:340px;height:480px;border-radius:16px';
      host.append(canvas);
      measured.push(drawRolledFace(canvas, degrees, glasses, cap, faceRoll, tryOnPlacement));
    }
    return measured;

    function loadPng(src: string): Promise<HTMLImageElement> {
      return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error(src));
        img.src = src;
      });
    }

    function drawRolledFace(
      canvas: HTMLCanvasElement,
      degrees: number,
      glasses: HTMLImageElement,
      cap: HTMLImageElement,
      readRoll: (marks: { x: number; y: number }[], w: number, h: number) => number | null,
      place: (marks: { x: number; y: number }[], w: number, h: number) => { glassesX: number; glassesY: number; glassesWidth: number; hatX: number } | null,
    ): number {
      const w = canvas.width;
      const h = canvas.height;
      const rad = (degrees * Math.PI) / 180;
      const mid = w / 2;
      const eyeY = 230;
      const eyeHalf = 54;
      const templeHalf = 92;
      const slope = Math.tan(rad);
      const at = (half: number) => ({
        left: { x: mid - half, y: eyeY - slope * half },
        right: { x: mid + half, y: eyeY + slope * half },
      });
      const eyes = at(eyeHalf);
      const temples = at(templeHalf);
      const marks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.45 }));
      const video = (screen: { x: number; y: number }) => ({ x: (w - screen.x) / w, y: screen.y / h });
      marks[33] = video(eyes.left);
      marks[263] = video(eyes.right);
      marks[127] = video(temples.left);
      marks[356] = video(temples.right);
      marks[1] = video({ x: mid, y: eyeY + 28 });
      marks[10] = video({ x: mid, y: eyeY - 78 });
      marks[152] = video({ x: mid, y: eyeY + 120 });
      marks[234] = video({ x: mid - 100, y: eyeY + 20 });
      marks[454] = video({ x: mid + 100, y: eyeY + 20 });
      const roll = readRoll(marks, w, h) ?? 0;
      const placed = place(marks, w, h);
      const ctx = canvas.getContext('2d');
      if (!ctx || !placed) return roll;
      ctx.fillStyle = '#cbb9a4';
      ctx.fillRect(0, 0, w, h);
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      const vx = (marks[33].x + marks[263].x) / 2 * w;
      const vy = (marks[33].y + marks[263].y) / 2 * h;
      ctx.translate(vx, vy);
      ctx.rotate(roll);
      ctx.fillStyle = '#e3b898';
      ctx.beginPath();
      ctx.ellipse(0, 18, 108, 138, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f4f1ec';
      ctx.beginPath();
      ctx.ellipse(-eyeHalf, 0, 22, 12, 0, 0, Math.PI * 2);
      ctx.ellipse(eyeHalf, 0, 22, 12, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#3a2a22';
      ctx.beginPath();
      ctx.arc(-eyeHalf, 0, 6, 0, Math.PI * 2);
      ctx.arc(eyeHalf, 0, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2f6f86';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-150, 0);
      ctx.lineTo(150, 0);
      ctx.stroke();
      ctx.restore();
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.translate(placed.glassesX, placed.glassesY);
      ctx.rotate(roll);
      const dw = placed.glassesWidth;
      const dh = dw * (glasses.naturalHeight / glasses.naturalWidth);
      ctx.drawImage(glasses, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();
      ctx.save();
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
      ctx.translate(vx, vy);
      ctx.rotate(roll);
      const hw = 210;
      const hh = hw * (cap.naturalHeight / cap.naturalWidth);
      ctx.drawImage(cap, -hw / 2, -150 - hh * 0.26, hw, hh);
      ctx.restore();
      ctx.fillStyle = '#2b2622';
      ctx.font = '700 18px sans-serif';
      ctx.fillText(degrees > 0 ? `+${degrees}°` : `${degrees}°`, 16, 32);
      return roll;
    }
  });
  const deg = Math.PI / 180;
  expect(rolls[0]).toBeCloseTo(0, 2);
  expect(rolls[1]).toBeCloseTo(-10 * deg, 2);
  expect(rolls[2]).toBeCloseTo(10 * deg, 2);
  await page.locator('#roll-0').screenshot({ path: `${shots}/glasses-roll-0.png` });
  await page.locator('#roll-10').screenshot({ path: `${shots}/glasses-roll-plus10.png` });
  await page.locator('#roll-minus10').screenshot({ path: `${shots}/glasses-roll-minus10.png` });
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'roll-shelf', cond: 'IH', storeMs: '120000' }));
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await page.locator('#tutorial-video-next').click();
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-phase="store"]')).toBeVisible();
  await expect(page.locator('[data-item-id="sunglass-rectangle"]')).toBeVisible();
  await page.locator('.store').screenshot({ path: `${shots}/glasses-shelf.png` });
});

async function enterStore(page: Page, pid: string, cond: string): Promise<void> {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid, cond, storeMs: '300000' }));
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await page.locator('#tutorial-video-next').click();
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-phase="store"]')).toBeVisible();
}

test('popular sunglasses are on the shelf and can be worn', async ({ page }) => {
  await enterStore(page, 'popular-ih', 'IH');
  for (const [id, name] of [
    ['sunglass-aviator', 'Aviator'],
    ['sunglass-wayfarer', 'Wayfarer'],
    ['sunglass-rectangle', 'Rectangle'],
    ['sunglass-round', 'Round'],
    ['sunglass-cateye', 'Cat-eye'],
    ['sunglass-square', 'Square'],
  ] as const) {
    await expect(page.locator(`[data-item-id="${id}"]`)).toContainText(name);
  }
  const rail = page.locator('section[data-rail="sunglasses"]');
  await expect(rail).not.toContainText('Sport shield');
  await expect(rail).not.toContainText('Oversized');
  await page.locator('.store').screenshot({ path: `${shots}/popular-shelf.png` });
  for (const [id, name, file] of [
    ['sunglass-aviator', 'Aviator', 'popular-worn-aviator.png'],
    ['sunglass-wayfarer', 'Wayfarer', 'popular-worn-wayfarer.png'],
    ['sunglass-cateye', 'Cat-eye', 'popular-worn-cateye.png'],
  ] as const) {
    await pinchShelf(page, id, 0.02);
    await releaseHand(page);
    await page.evaluate(() => window.__study4.setHand(null));
    await frames(page);
    await expect(page.locator(`[data-item-id="${id}"]`)).toHaveClass(/is-worn/);
    await expect(page.locator('[data-look]')).toContainText(name);
    await page.locator('.store').screenshot({ path: `${shots}/${file}` });
  }
  await enterStore(page, 'popular-jh', 'JH');
  await expect(page.locator('[data-item-id="sunglass-wayfarer"]')).toContainText('Wayfarer');
  await expect(page.locator('[data-item-id="sunglass-square"]')).toContainText('Square');
});

/** True when the partner's voice element is muted (or missing), false when it is audible. */
async function partnerVoiceMuted(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const el = document.querySelector('[data-partner-audio]');
    return el instanceof HTMLAudioElement ? el.muted : true;
  });
}

/** Fake-camera page that already allowed the camera: webcam check, tutorial video, then the store. */
async function walkToStore(page: Page): Promise<void> {
  await expect(page.locator('#webcam-next')).toBeEnabled({ timeout: 20000 });
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
    const next = document.querySelector<HTMLButtonElement>('#tutorial-video-next');
    if (next) next.disabled = false;
  });
  await page.locator('#tutorial-video-next').click();
  await expect(page.locator('#enter-store')).toBeEnabled({ timeout: 15000 });
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-phase="store"]')).toBeVisible();
}

async function remoteAudio(page: Page): Promise<{ count: number; live: boolean; enabled: boolean; trackMuted: boolean; elementMuted: boolean; paused: boolean; volume: number } | null> {
  return page.evaluate(() => {
    const el = document.querySelector('[data-partner-audio]');
    if (!(el instanceof HTMLAudioElement) || !(el.srcObject instanceof MediaStream)) return null;
    const track = el.srcObject.getAudioTracks()[0];
    return {
      count: el.srcObject.getAudioTracks().length,
      live: track?.readyState === 'live',
      enabled: !!track?.enabled,
      trackMuted: !!track?.muted,
      elementMuted: el.muted,
      paused: el.paused,
      volume: el.volume,
    };
  });
}

test('end experience goes to the cart in an individual session', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'end-ih', cond: 'IH', storeMs: '300000' }));
  await reachStore(page);
  await expect(page.locator('#finish-store')).toBeVisible();
  await expect(page.locator('#finish-store')).toBeEnabled();
  await page.locator('#finish-store').click();
  await expect(page.locator('[data-confirm-end]')).toContainText('確定要結束體驗嗎？');
  await page.locator('#finish-confirm').click();
  await expect(page.locator('[data-cart-product]').first()).toBeVisible();
  const types = await page.evaluate(() => window.__study4.events().map((event) => event.type));
  expect(types).toContain('store_end');
  expect(types).not.toContain('session_end');
});

test('end experience asks first, and Cancel keeps the store open', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'end-cancel', cond: 'IL', storeMs: '300000' }));
  await reachStore(page);
  await page.locator('#finish-store').click();
  const dialog = page.locator('[data-confirm-end]');
  await expect(dialog).toContainText('End the experience?');
  await expect(dialog.locator('#finish-cancel')).toContainText('取消');
  await expect(dialog.locator('#finish-confirm')).toContainText('確認結束');
  await page.locator('#finish-cancel').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#finish-store')).toBeVisible();
  await expect(page.locator('[data-cart-product]')).toHaveCount(0);
  const types = await page.evaluate(() => window.__study4.events().map((event) => event.type));
  expect(types).toContain('finish_confirm_open');
  expect(types).toContain('finish_cancel');
  expect(types).not.toContain('store_end');
});

test('back on the cart returns to the store with the time left and keeps the cart', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'cart-back', cond: 'IH', storeMs: '300000' }));
  await reachStore(page);
  await page.locator('#finish-store').click();
  await page.locator('#finish-confirm').click();
  const back = page.locator('#cart-back');
  await expect(back).toContainText('返回商店');
  await page.locator('[data-cart-product]').first().click();
  await expect(page.locator('[data-cart-lines] .cart-line')).toHaveCount(1);
  await back.click();
  await expect(page.locator('#finish-store')).toBeVisible();
  await expect(page.locator('[data-cart-product]')).toHaveCount(0);
  await page.locator('#finish-store').click();
  await page.locator('#finish-confirm').click();
  await expect(page.locator('[data-cart-lines] .cart-line')).toHaveCount(1);
  const types = await page.evaluate(() => window.__study4.events().map((event) => event.type));
  expect(types).toContain('cart_back');
  expect(types).toContain('store_resume');
  expect(types.filter((type) => type === 'store_end')).toHaveLength(2);
});

test('the individual English site shows cart prices in US dollars', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'usd-IH', cond: 'IH', storeMs: '4000' }));
  await reachStore(page);
  await expect(page.locator('[data-cart-product]').first()).toBeVisible({ timeout: 15000 });
  await expect(page.locator('[data-cart-product="sunglass-aviator"] .cart-price')).toHaveText('$59');
  await page.locator('[data-cart-product="sunglass-aviator"]').click();
  await page.locator('[data-cart-product="hat-cap"]').click();
  await expect(page.locator('[data-cart-lines]')).toContainText('$59');
  await expect(page.locator('[data-cart-total]')).toContainText('Total $84');
  await expect(page.locator('.cart-page')).not.toContainText('NT$');
  await page.screenshot({ path: 'test-results/cart-usd-IH.png' });
  await page.locator('#cart-buy').click();
  await expect(page.locator('#confirm-clips')).toBeVisible({ timeout: 15000 });
  await page.locator('#confirm-clips').click();
  await expect.poll(() => doneBuyval(page, 'usd-IH', 'IH'), { timeout: 15000 }).toBe(84);
});

/** buyval from the row this page saved at the end (study4:done:<pid>:<cond>). */
async function doneBuyval(page: import('@playwright/test').Page, pid: string, cond: string): Promise<number | null> {
  return page.evaluate(([p, c]) => {
    const raw = sessionStorage.getItem(`study4:done:${p}:${c}`);
    return raw ? Number(JSON.parse(raw).buyval) : null;
  }, [pid, cond]);
}

for (const [cond, unit, total, buyval] of [['JL', '$59', '$84', 84], ['JH', 'NT$1,890', 'NT$2,680', 2680], ['JL-ZH', 'NT$1,890', 'NT$2,680', 2680]] as const) {
  test(`two-person ${cond} cart shows ${unit} for the Aviator`, async ({ browser }) => {
    test.setTimeout(120000);
    const context = await browser.newContext();
    const host = await context.newPage();
    const guest = await context.newPage();
    await host.setViewportSize({ width: 1366, height: 640 });
    await guest.setViewportSize({ width: 1366, height: 640 });
    const shared = { cond, partner: 'live', room: `usd${cond.toLowerCase()}1`, signal: 'local', storeMs: '6000' };
    await host.goto(url({ ...shared, pid: `usd-${cond}-host`, seat: 'host' }));
    await guest.goto(url({ ...shared, pid: `usd-${cond}-guest`, seat: 'guest' }));
    await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 15000 });
    await Promise.all([reachStore(host), reachStore(guest)]);
    await expect(host.locator('[data-cart-product]').first()).toBeVisible({ timeout: 20000 });
    await expect(host.locator('[data-cart-product="sunglass-aviator"] .cart-price')).toHaveText(unit);
    await host.locator('[data-cart-product="sunglass-aviator"]').click();
    await host.locator('[data-cart-product="hat-cap"]').click();
    await expect(host.locator('[data-cart-total]')).toContainText(`Total ${total}`);
    if (cond === 'JL') await expect(host.locator('.cart-page')).not.toContainText('NT$');
    await host.screenshot({ path: `test-results/cart-${cond}.png` });
    await host.locator('#cart-buy').click();
    await expect(guest.locator('#cart-skip')).toBeVisible({ timeout: 20000 });
    await guest.locator('#cart-skip').click();
    for (const page of [host, guest]) {
      await expect(page.locator('#confirm-clips')).toBeVisible({ timeout: 20000 });
      await page.locator('#confirm-clips').click();
    }
    await expect.poll(() => doneBuyval(host, `usd-${cond}-host`, cond), { timeout: 20000 }).toBe(buyval);
    await context.close();
  });
}

test('a store that runs out of time opens the cart without Back', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 640 });
  await page.goto(url({ pid: 'no-back', cond: 'IH', storeMs: '4000' }));
  await reachStore(page);
  await expect(page.locator('[data-cart-product]').first()).toBeVisible({ timeout: 10000 });
  await expect(page.locator('#cart-back')).toHaveCount(0);
});

test('the host can end a live session and the joiner is told', async ({ browser }) => {
  test.setTimeout(120000);
  const context = await browser.newContext();
  const host = await context.newPage();
  const guest = await context.newPage();
  await host.setViewportSize({ width: 1366, height: 640 });
  await guest.setViewportSize({ width: 1366, height: 640 });
  const shared = { cond: 'JH', partner: 'live', room: 'endroom1', signal: 'local', debug: '1', storeMs: '300000' };
  await host.goto(url({ ...shared, pid: 'end-host', seat: 'host' }));
  await guest.goto(url({ ...shared, pid: 'end-guest', seat: 'guest' }));
  await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 10000 });
  await Promise.all([reachStore(host), reachStore(guest)]);
  // The host is in the store with the partner channel already open, not still waiting on the handshake.
  await expect(host.locator('[data-debug-status]')).toContainText('data up');
  await expect(host.locator('[data-debug-status]')).toContainText('host');
  const button = host.locator('#finish-store');
  await expect(button).toBeVisible();
  await expect(button).toBeEnabled();
  const hit = await host.evaluate(() => {
    const node = document.querySelector('#finish-store');
    if (!(node instanceof HTMLButtonElement)) return { ok: false, reason: 'missing' };
    const rect = node.getBoundingClientRect();
    const top = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const covered = top !== node && !node.contains(top);
    return {
      ok: !node.disabled && !node.hidden && rect.width > 0 && !covered,
      disabled: node.disabled,
      hidden: node.hidden,
      coveredBy: covered ? `${top?.id || ''} ${top?.className || top?.tagName || ''}`.trim() : '',
    };
  });
  expect(hit).toEqual({ ok: true, disabled: false, hidden: false, coveredBy: '' });
  const box = await button.boundingBox();
  if (!box) throw new Error('End experience has no box on the host');
  await host.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await host.locator('#finish-confirm').click();
  await expect(host.locator('[data-cart-product]').first()).toBeVisible();
  const hostTypes = await host.evaluate(() => window.__study4.events().map((event) => event.type));
  expect(hostTypes).toContain('store_end');
  await expect(guest.locator('[data-partner-finished]')).toContainText('Your partner has finished');
  await expect(guest.locator('#finish-store')).toBeVisible();
  await expect(guest.locator('#finish-store')).toBeEnabled();
  // Back on the host's cart clears the joiner's "partner has finished" note.
  await host.locator('#cart-back').click();
  await expect(guest.locator('[data-partner-finished]')).toBeHidden();
  await guest.locator('#finish-store').click();
  await guest.locator('#finish-confirm').click();
  await expect(guest.locator('[data-cart-product]').first()).toBeVisible();
  await context.close();
});

test('a joiner who types the room code hears the host, and the host hears the joiner', async () => {
  test.setTimeout(90000);
  const browser = await chromium.launch({
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  });
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const host = await context.newPage();
  const joiner = await context.newPage();
  const room = 'codejoin1';
  await host.goto(url({ pid: 'audio-host', cond: 'JH', partner: 'live', room, sim: '0', audio: 'on', debug: '1', storeMs: '120000' }));
  await host.locator('#allow').click();
  await joiner.goto(url({ pid: 'audio-guest', cond: 'JH', sim: '0', audio: 'on', debug: '1', storeMs: '120000' }));
  await joiner.locator('#room-input').fill('CODEJOIN1');
  await Promise.all([
    joiner.waitForURL(/room=codejoin1/),
    joiner.locator('#join-room').click(),
  ]);
  await expect(joiner).toHaveURL(/audio=on/);
  await joiner.locator('#allow').click();
  await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  await expect(joiner.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  await host.locator('#allow').click({ timeout: 1000 }).catch(() => undefined);
  await joiner.locator('body').click({ position: { x: 8, y: 8 } });
  // Before the store the voice arrives but is not played out loud.
  const silent = { count: 1, live: true, enabled: true, trackMuted: false, elementMuted: true, paused: false, volume: 1 };
  await expect.poll(() => remoteAudio(joiner), { timeout: 15000 }).toEqual(silent);
  await expect.poll(() => remoteAudio(host), { timeout: 15000 }).toEqual(silent);
  await walkToStore(host);
  await walkToStore(joiner);
  const heard = { ...silent, elementMuted: false };
  await expect.poll(() => remoteAudio(joiner), { timeout: 15000 }).toEqual(heard);
  await expect.poll(() => remoteAudio(host), { timeout: 15000 }).toEqual(heard);
  await expect(joiner.locator('[data-debug-audio]')).toContainText('Remote audio: playing');
  await expect(joiner.locator('[data-debug-audio]')).toContainText('Local mic: live enabled unmuted');
  await expect(host.locator('[data-debug-audio]')).toContainText('Remote audio: playing');
  await expect(host.locator('[data-debug-audio]')).toContainText('Local mic: live enabled unmuted');
  await context.close();
  await browser.close();
});

function writeToneWav(path: string): void {
  const sampleRate = 48000;
  const seconds = 2;
  const count = sampleRate * seconds;
  const data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + count * 2, 4);
  data.write('WAVE', 8);
  data.write('fmt ', 12);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(count * 2, 40);
  for (let i = 0; i < count; i += 1) {
    const sample = Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 0.65;
    data.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sample * 32767))), 44 + i * 2);
  }
  writeFileSync(path, data);
}

async function voiceLevels(page: Page): Promise<{ local: number; remote: number }> {
  return page.locator('[data-debug-levels]').evaluate((node) => ({
    local: Number((node as HTMLElement).dataset.localLevel || '0'),
    remote: Number((node as HTMLElement).dataset.remoteLevel || '0'),
  }));
}

test('a tone file is audible energy both ways, including a code-entry guest', async () => {
  test.setTimeout(90000);
  const tone = '/tmp/study4-tone.wav';
  writeToneWav(tone);
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${tone}`,
    ],
  });
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const host = await context.newPage();
  const joiner = await context.newPage();
  const room = 'tonejoin1';
  await host.goto(url({ pid: 'tone-host', cond: 'JH', partner: 'live', room, sim: '0', audio: 'on', debug: '1', storeMs: '120000' }));
  await host.locator('#allow').click();
  await joiner.goto(url({ pid: 'tone-guest', cond: 'JH', sim: '0', audio: 'on', debug: '1', storeMs: '120000' }));
  await joiner.locator('#room-input').fill('TONEJOIN1');
  await Promise.all([
    joiner.waitForURL(/room=tonejoin1/),
    joiner.locator('#join-room').click(),
  ]);
  await expect(joiner).toHaveURL(/audio=on/);
  await joiner.locator('#allow').click();
  await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  await expect(joiner.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  await host.locator('body').click({ position: { x: 8, y: 8 } });
  await joiner.locator('body').click({ position: { x: 8, y: 8 } });
  const energy = { local: 0.02, remote: 0.02 };
  await expect.poll(async () => {
    const levels = await voiceLevels(joiner);
    return levels.local >= energy.local && levels.remote >= energy.remote;
  }, { timeout: 20000 }).toBe(true);
  await expect.poll(async () => {
    const levels = await voiceLevels(host);
    return levels.local >= energy.local && levels.remote >= energy.remote;
  }, { timeout: 20000 }).toBe(true);
  await expect(joiner.locator('[data-debug-levels]')).toContainText('Local mic level:');
  await expect(joiner.locator('[data-debug-levels]')).toContainText('Remote level:');
  await expect(joiner.locator('[data-debug-levels]')).toContainText('echoCancellation on');
  await expect(joiner.locator('[data-debug-levels]')).toContainText('Input:');
  await expect(host.locator('[data-debug-levels]')).toContainText('echoCancellation on');
  await expect(joiner.locator('[data-debug-aec]')).toContainText('Echo cancellation stays on');
  const videoMuted = await joiner.evaluate(() => {
    const video = document.querySelector('[data-partner-video]');
    const audio = document.querySelector('[data-partner-audio]');
    return {
      video: video instanceof HTMLVideoElement ? video.muted : null,
      audio: audio instanceof HTMLAudioElement ? audio.muted : null,
      hidden: audio instanceof HTMLAudioElement ? getComputedStyle(audio).display === 'none' : null,
    };
  });
  // Still before the store, so the voice element is muted; it is never hidden.
  expect(videoMuted.audio).toBe(true);
  expect(videoMuted.hidden).toBe(false);
  // The partner picture is mounted with the store. When it is on screen it stays muted so voice is not doubled.
  if (videoMuted.video !== null) expect(videoMuted.video).toBe(true);
  await context.close();
  await browser.close();
});

test('the partner card has one mic and one voice button in a single row', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 720 });
  await page.goto(url({ pid: 'card-ui', cond: 'JH', partner: 'live', room: 'cardroom1', signal: 'local', seat: 'host', audio: 'on', storeMs: '300000' }));
  const guest = await page.context().newPage();
  await guest.setViewportSize({ width: 1366, height: 720 });
  await guest.goto(url({ pid: 'card-guest', cond: 'JH', partner: 'live', room: 'cardroom1', signal: 'local', seat: 'guest', audio: 'on', storeMs: '300000' }));
  await expect(page.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 10000 });
  await reachStore(page);
  const layout = await page.evaluate(() => {
    const card = document.querySelector('.partner.pip');
    const mic = card?.querySelector('[data-mic]');
    const hats = document.querySelector('.float-side.right');
    if (!(mic instanceof HTMLElement) || !(hats instanceof HTMLElement)) return null;
    const micBox = mic.getBoundingClientRect();
    const hatBox = hats.getBoundingClientRect();
    const hits = micBox.left < hatBox.right && micBox.right > hatBox.left && micBox.top < hatBox.bottom && micBox.bottom > hatBox.top;
    return {
      voices: card?.querySelectorAll('[data-partner-voice]').length ?? 0,
      mics: card?.querySelectorAll('[data-mic]').length ?? 0,
      pickers: card?.querySelectorAll('[data-mic-device]').length ?? 0,
      micHitsHats: hits,
    };
  });
  expect(layout).toEqual({ voices: 0, mics: 1, pickers: 0, micHitsHats: false });
  await page.locator('.partner.pip').screenshot({ path: `${shots}/partner-card.png` });
  await guest.close();
});

test('the mic-check meter runs on the allow click and lists microphones', async () => {
  test.setTimeout(60000);
  const tone = '/tmp/study4-tone.wav';
  writeToneWav(tone);
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${tone}`,
    ],
  });
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 720 });
  await page.goto(url({ pid: 'meter1', cond: 'JH', partner: 'live', room: 'meterroom', sim: '0', audio: 'on', debug: '1', storeMs: '300000' }));
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled({ timeout: 20000 });
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await page.locator('#tutorial-video-next').click();
  await expect(page.locator('[data-debug-voice] [data-meter-state]')).toContainText('running');
  await expect(page.locator('[data-debug-voice] [data-mic-device] option')).not.toHaveCount(0);
  await expect(page.locator('[data-debug-voice] [data-partner-voice]')).toHaveCount(1);
  await expect(page.locator('.card [data-partner-voice]')).toHaveCount(0);
  await expect.poll(async () => page.locator('[data-local-meter-fill]').evaluate((node) => Number.parseFloat((node as HTMLElement).style.width || '0'))).toBeGreaterThan(5);
  const logged = await page.evaluate(() => {
    const hook = (window as unknown as { __live?: { events: () => Array<Record<string, unknown>> } }).__live;
    return hook?.events().filter((event) => event.type === 'mic_device') ?? [];
  });
  expect(logged.some((event) => event.audioContext === 'running' && event.autoGainControl === true && event.readyState === 'live' && event.enabled === true && typeof event.label === 'string')).toBe(true);
  await expect(page.locator('[data-mic-silent]')).toBeHidden();
  await context.close();
  await browser.close();
});

function writeSilentWav(path: string): void {
  const sampleRate = 48000;
  const count = sampleRate;
  const data = Buffer.alloc(44 + count * 2);
  data.write('RIFF', 0);
  data.writeUInt32LE(36 + count * 2, 4);
  data.write('WAVE', 8);
  data.write('fmt ', 12);
  data.writeUInt32LE(16, 16);
  data.writeUInt16LE(1, 20);
  data.writeUInt16LE(1, 22);
  data.writeUInt32LE(sampleRate, 24);
  data.writeUInt32LE(sampleRate * 2, 28);
  data.writeUInt16LE(2, 32);
  data.writeUInt16LE(16, 34);
  data.write('data', 36);
  data.writeUInt32LE(count * 2, 40);
  writeFileSync(path, data);
}

async function reachMicCheck(page: Page): Promise<void> {
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await page.locator('#tutorial-video-next').click();
}

test('the pre-store screen is the short intro and a waiting line', async ({ page }) => {
  await page.setViewportSize({ width: 1366, height: 720 });
  await page.goto(url({ pid: 'intro-host', cond: 'JH', partner: 'live', room: '5f6z6k', signal: 'local', seat: 'host', audio: 'on', storeMs: '300000' }));
  await reachMicCheck(page);
  await expect(page.locator('h1')).toContainText('You will now enter the store for five minutes');
  await expect(page.locator('body')).toContainText('A partner will be in the store with you');
  await expect(page.locator('[data-wait-partner]')).toContainText('Waiting for your partner');
  await expect(page.locator('[data-room-code]')).toContainText('Room 5f6z6k');
  await expect(page.locator('[data-hear-partner]')).toHaveCount(0);
  await expect(page.locator('[data-partner-voice]')).toHaveCount(0);
  await expect(page.locator('[data-local-meter]')).toHaveCount(0);
  await expect(page.locator('#enter-store')).toBeDisabled();
  await page.locator('.card').screenshot({ path: `${shots}/pre-store.png` });
});

test('a silent microphone does not cover the partner picture', async () => {
  test.setTimeout(90000);
  const tone = '/tmp/study4-silence.wav';
  writeSilentWav(tone);
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${tone}`,
    ],
  });
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const page = await context.newPage();
  await page.setViewportSize({ width: 1366, height: 720 });
  await page.goto(url({ pid: 'silent-mic', cond: 'JH', partner: 'live', room: 'silroom1', signal: 'local', seat: 'host', sim: '0', audio: 'on', debug: '1', storeMs: '300000' }));
  await page.locator('#allow').click();
  await expect(page.locator('#webcam-next')).toBeEnabled({ timeout: 20000 });
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
    const next = document.querySelector<HTMLButtonElement>('#tutorial-video-next');
    if (next) next.disabled = false;
  });
  await page.locator('#tutorial-video-next').click();
  await expect(page.locator('[data-debug-voice] [data-meter-state]')).toContainText('running');
  const guest = await context.newPage();
  await guest.goto(url({ pid: 'silent-guest', cond: 'JH', partner: 'live', room: 'silroom1', signal: 'local', seat: 'guest', audio: 'on', storeMs: '300000' }));
  await expect(page.locator('#enter-store')).toBeEnabled({ timeout: 10000 });
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-mic-toast]')).toBeHidden();
  await page.waitForTimeout(11000);
  await expect(page.locator('[data-mic-toast]')).toBeHidden();
  await context.close();
  await browser.close();
});

test('a reloaded partner is accepted again and Hear partner waits until connected', async ({ browser }) => {
  const context = await browser.newContext();
  const host = await context.newPage();
  const guest = await context.newPage();
  await host.setViewportSize({ width: 1366, height: 720 });
  await guest.setViewportSize({ width: 1366, height: 720 });
  const shared = { cond: 'JH', partner: 'live', room: 'rejoin1', signal: 'local', audio: 'on', storeMs: '300000' };
  await host.goto(url({ ...shared, pid: 're-host', seat: 'host' }));
  await reachMicCheck(host);
  await expect(host.locator('[data-wait-partner]')).toBeVisible();
  await expect(host.locator('[data-room-code]')).toContainText('Room rejoin1');
  await expect(host.locator('#enter-store')).toBeDisabled();
  await guest.goto(url({ ...shared, pid: 're-host', seat: 'guest' }));
  await expect(guest.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 10000 });
  await expect(host.locator('[data-wait-partner]')).toBeHidden();
  await expect(host.locator('#enter-store')).toBeEnabled();
  await guest.reload();
  await guest.locator('#allow').click();
  await expect(guest.locator('#webcam-next')).toBeEnabled();
  await guest.locator('#webcam-next').click();
  await guest.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await guest.locator('#tutorial-video-next').click();
  await expect(guest.locator('[data-wait-partner]')).toBeHidden();
  await expect(guest.locator('[data-room-code]')).toContainText('Room rejoin1');
  await expect(guest.locator('#enter-store')).toBeEnabled();
  await expect(host.locator('#enter-store')).toBeEnabled();
  await context.close();
});

async function rtcStat(page: Page): Promise<{ bytes: number; level: number; line: string }> {
  return page.locator('[data-debug-rtc]').evaluate((node) => ({
    bytes: Number((node as HTMLElement).dataset.bytesReceived || '0'),
    level: Number((node as HTMLElement).dataset.audioLevel || '0'),
    line: node.textContent || '',
  }));
}

async function expectInboundAudio(page: Page): Promise<void> {
  await expect.poll(async () => {
    const stat = await rtcStat(page);
    return stat.bytes > 0 && stat.level > 0 && /m=audio 1/.test(stat.line) && /sendrecv/.test(stat.line);
  }, { timeout: 20000 }).toBe(true);
}

test('inbound audio stats are live for URL join and code join, JH and JL', async () => {
  test.setTimeout(240000);
  const tone = '/tmp/study4-tone.wav';
  writeToneWav(tone);
  const cases = [
    { cond: 'JH', join: 'url' },
    { cond: 'JH', join: 'code' },
    { cond: 'JL', join: 'url' },
    { cond: 'JL', join: 'code' },
  ] as const;
  for (const [index, item] of cases.entries()) {
    const browser = await chromium.launch({
      args: [
        '--use-fake-device-for-media-stream',
        '--use-fake-ui-for-media-stream',
        `--use-file-for-fake-audio-capture=${tone}`,
      ],
    });
    const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
    const host = await context.newPage();
    const guest = await context.newPage();
    const room = `st${index}${item.cond.toLowerCase()}`;
    const shared = { cond: item.cond, partner: 'live', sim: '0', audio: 'on', debug: '1', storeMs: '180000' };
    await host.goto(url({ ...shared, pid: `stat-host-${item.cond}-${item.join}`, room }));
    await host.locator('#allow').click();
    if (item.join === 'url') {
      await guest.goto(url({ ...shared, pid: `stat-guest-${item.cond}-${item.join}`, room }));
    } else {
      await guest.goto(url({ ...shared, pid: `stat-guest-${item.cond}-${item.join}` }));
      await guest.locator('#room-input').fill(room);
      await Promise.all([guest.waitForURL(new RegExp(`room=${room}`)), guest.locator('#join-room').click()]);
    }
    await guest.locator('#allow').click();
    await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
    await expect(guest.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
    const preview = await host.evaluate(() => {
      const el = document.querySelector('video.camera');
      return el instanceof HTMLVideoElement && el.srcObject instanceof MediaStream ? el.srcObject.getAudioTracks().length : -1;
    });
    expect(preview).toBe(0);
    await expectInboundAudio(host);
    await expectInboundAudio(guest);
    if (item.cond === 'JH' && item.join === 'code') {
      await expect(host.locator('#webcam-next')).toBeEnabled({ timeout: 20000 });
      await host.locator('#webcam-next').click();
      await host.locator('[data-tutorial-video]').evaluate((node) => {
        if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
      });
      await host.locator('#tutorial-video-next').click();
      await host.locator('#enter-store').click();
      await expect(host.locator('.partner.pip [data-partner-voice]')).toHaveCount(0);
      await expect(host.locator('.partner.pip [data-mic]')).toHaveCount(1);
      await expect(host.locator('[data-mic]')).toContainText('Mic on');
      await host.locator('[data-mic]').click();
      await expect.poll(async () => /sender \S+ \S+ disabled/.test((await rtcStat(host)).line), { timeout: 8000 }).toBe(true);
      await host.locator('[data-mic]').click();
      await expect.poll(async () => /sender \S+ \S+ enabled/.test((await rtcStat(host)).line), { timeout: 8000 }).toBe(true);
      await expectInboundAudio(guest);
    }
    await context.close();
    await browser.close();
  }
});

test('entering the store joins voice without a separate button', async ({ browser }) => {
  test.setTimeout(90000);
  const context = await browser.newContext();
  const host = await context.newPage();
  const guest = await context.newPage();
  await host.setViewportSize({ width: 1366, height: 720 });
  await guest.setViewportSize({ width: 1366, height: 720 });
  const shared = { cond: 'JL', partner: 'live', room: 'vjroom1', signal: 'local', audio: 'on', storeMs: '300000' };
  await host.goto(url({ ...shared, pid: 'vj-host', seat: 'host' }));
  await guest.goto(url({ ...shared, pid: 'vj-guest', seat: 'guest' }));
  await Promise.all([reachStore(host), reachStore(guest)]);
  const mic = host.locator('[data-mic]');
  await expect(mic).toBeVisible({ timeout: 15000 });
  await expect(mic).toContainText('Mic on');
  await expect(host.locator('body')).not.toContainText('Connect voice');
  const types = await host.evaluate(() => window.__study4.events().map((event) => event.type));
  expect(types).toContain('voice_join');
  await context.close();
});

test('a pinch over the mic button does not mute it', async ({ browser }) => {
  const context = await browser.newContext();
  const host = await context.newPage();
  const guest = await context.newPage();
  await host.setViewportSize({ width: 1366, height: 720 });
  await guest.setViewportSize({ width: 1366, height: 720 });
  const shared = { cond: 'JH', partner: 'live', room: 'pinchmic', signal: 'local', audio: 'on', storeMs: '300000' };
  await host.goto(url({ ...shared, pid: 'pinch-host', seat: 'host' }));
  await guest.goto(url({ ...shared, pid: 'pinch-guest', seat: 'guest' }));
  await reachStore(host);
  const pos = await host.evaluate(() => {
    const stage = document.querySelector('.stage')!.getBoundingClientRect();
    const mic = document.querySelector('[data-mic]')!.getBoundingClientRect();
    return {
      x: (mic.left + mic.width / 2 - stage.left) / stage.width,
      y: (mic.top + mic.height / 2 - stage.top) / stage.height,
    };
  });
  await host.evaluate((point) => window.__study4.setHand({ rawX: point.x, rawY: point.y, pinch: 0.25 }), pos);
  await host.waitForTimeout(800);
  await host.evaluate((point) => window.__study4.setHand({ rawX: point.x, rawY: point.y, pinch: 0.01 }), pos);
  await host.waitForTimeout(200);
  await expect(host.locator('[data-mic]')).toContainText('Mic on');
  await host.locator('[data-mic]').click();
  await expect(host.locator('[data-mic]')).toContainText('Mic off');
  await context.close();
});

test('entering the store and returning from the cart keeps two-way audio', async () => {
  test.setTimeout(120000);
  const tone = '/tmp/study4-tone.wav';
  writeToneWav(tone);
  const browser = await chromium.launch({
    args: [
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
      `--use-file-for-fake-audio-capture=${tone}`,
    ],
  });
  const context = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const host = await context.newPage();
  const guest = await context.newPage();
  const room = 'voicecart';
  const shared = { cond: 'JH', partner: 'live', room, sim: '0', audio: 'on', debug: '1', storeMs: '300000' };
  await host.goto(url({ ...shared, pid: 'cart-host' }));
  await host.locator('#connect-id').fill('cart-host');
  await host.locator('#allow').click();
  await guest.goto(url({ ...shared, pid: 'cart-guest' }));
  await guest.locator('#connect-id').fill('cart-guest');
  await guest.locator('#allow').click();
  await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 25000 });
  for (const page of [host, guest]) {
    await expect(page.locator('#webcam-next')).toBeEnabled({ timeout: 20000 });
    await page.locator('#webcam-next').click();
    await page.locator('[data-tutorial-video]').evaluate((node) => {
      if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
      const next = document.querySelector<HTMLButtonElement>('#tutorial-video-next');
      if (next) next.disabled = false;
    });
    await page.locator('#tutorial-video-next').click();
    await expect(page.locator('#enter-store')).toBeEnabled({ timeout: 15000 });
    await page.locator('#enter-store').click();
    await expect(page.locator('[data-phase="store"]')).toBeVisible();
    await expect(page.locator('[data-mic]')).toContainText('Mic on');
    await expect(page.locator('body')).not.toContainText('Connect voice');
    // The host is in the store first: silent until the guest arrives.
    if (page === host) expect(await partnerVoiceMuted(host)).toBe(true);
  }
  await expect.poll(() => partnerVoiceMuted(host)).toBe(false);
  await expect.poll(() => partnerVoiceMuted(guest)).toBe(false);
  await expectInboundAudio(host);
  await expectInboundAudio(guest);
  await expect(host.locator('#finish-store')).toBeVisible({ timeout: 5000 });
  await host.locator('#finish-store').click();
  await host.locator('#finish-confirm').click();
  await expect(host.locator('#cart-back')).toBeVisible();
  // One person on the cart: both are silent, including the one still in the store.
  await expect.poll(() => partnerVoiceMuted(host)).toBe(true);
  await expect.poll(() => partnerVoiceMuted(guest)).toBe(true);
  await host.locator('#cart-back').click();
  await expect(host.locator('[data-phase="store"]')).toBeVisible();
  await expect.poll(() => partnerVoiceMuted(host)).toBe(false);
  await expect.poll(() => partnerVoiceMuted(guest)).toBe(false);
  await expectInboundAudio(host);
  await expectInboundAudio(guest);
  await context.close();
  await browser.close();
});

/** Keeps Sheet rows in the page (never sent): fetch and sendBeacon to Apps Script are caught before they leave. */
async function catchSheetRows(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const rows: string[] = [];
    (window as unknown as { __rows: string[] }).__rows = rows;
    const original = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (href.includes('script.google.com') && init?.method === 'POST') {
        rows.push(String(init.body ?? ''));
        return Promise.resolve(new Response('{"ok":true,"row":3}'));
      }
      return original(input, init);
    };
    navigator.sendBeacon = (href: string | URL, body?: BodyInit | null) => {
      if (String(href).includes('script.google.com')) { rows.push(String(body ?? '')); return true; }
      return false;
    };
  });
}

async function sheetRows(page: Page): Promise<{ row: { status?: string; reason?: string } }[]> {
  return page.evaluate(() => (window as unknown as { __rows: string[] }).__rows.map((body) => JSON.parse(body)));
}

test('the end page shows how to get paid on the English sites only, never the participant code', async ({ page }) => {
  for (const cond of ['IH', 'JH', 'JL-ZH'] as const) {
    await page.goto(url({ pid: `pay-${cond}`, cond, storeMs: '2500', partner: 'scripted' }));
    await reachStore(page);
    await expect(page.locator('#cart-skip')).toBeVisible({ timeout: 15000 });
    await page.locator('#cart-skip').click();
    await expect(page.locator('#confirm-clips')).toBeVisible({ timeout: 15000 });
    await page.locator('#confirm-clips').click();
    await expect(page.locator('.take-survey')).toBeVisible({ timeout: 15000 });
    const notice = page.locator('[data-pay-notice]');
    if (cond === 'IH') await expect(notice).toContainText('Important: How to get paid');
    else await expect(notice).toHaveCount(0);
    await expect(page.locator('#copy-pid')).toHaveCount(0);
    const text = await page.locator('.stage').innerText();
    expect(text).not.toContain(`pay-${cond}`);
    expect(text).not.toContain('participant code');
    if (cond === 'IH') expect(/[㐀-鿿]/.test(text)).toBe(false);
    else expect(text).not.toContain('Prolific');
  }
});

test('no face on the camera for 1 minute stops the study', async () => {
  test.setTimeout(150000);
  const camera = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const page = await camera.newPage({ viewport: { width: 1366, height: 768 } });
  try {
    await catchSheetRows(page);
    // The fake camera shows a test pattern with no face, and facecheck=skip is not set.
    await page.goto(`http://127.0.0.1:4173${url({ pid: 'noface-ih', cond: 'IH', sim: '0', facecheck: 'no', storeMs: '300000' })}`);
    await page.locator('#connect-id').fill('CLAUDE_TEST_NOFACE');
    await page.locator('#allow').click();
    await expect(page.locator('[data-phase="webcam"]')).toBeVisible({ timeout: 20000 });
    await page.waitForTimeout(15000);
    // The old 10-second fallback is gone: Continue stays off without a face.
    await expect(page.locator('#webcam-next')).toBeDisabled();
    await expect(page.locator('h1')).toHaveText('Cannot continue', { timeout: 60000 });
    await expect(page.locator('.stage')).toContainText('Please go back to Prolific and return your submission.');
    await expect(page.locator('.stage')).not.toContainText('攝影機');
    expect(await page.locator('#webcam-next').count()).toBe(0);
    const rows = await sheetRows(page);
    expect(rows.filter((body) => body.row.reason === 'no_face' && body.row.status === 'blocked')).toHaveLength(1);
    // Closing the page afterwards does not write a second row.
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    expect((await sheetRows(page)).length).toBe(1);
  } finally {
    await camera.close();
  }
});

test('when one person is stopped at the camera check, the partner is told and not left waiting', async () => {
  test.setTimeout(150000);
  const camera = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
  const context = await camera.newContext({ viewport: { width: 1366, height: 768 } });
  try {
    const host = await context.newPage();
    const guest = await context.newPage();
    await catchSheetRows(host);
    await catchSheetRows(guest);
    const shared = { cond: 'JH', partner: 'live', room: 'camstop1', signal: 'local', storeMs: '300000' };
    // The host has a real (fake) camera with no face; the guest is simulated, so its face check passes.
    await host.goto(`http://127.0.0.1:4173${url({ ...shared, pid: 'stop-host', seat: 'host', sim: '0', facecheck: 'no' })}`);
    await guest.goto(`http://127.0.0.1:4173${url({ ...shared, pid: 'stop-guest', seat: 'guest' })}`);
    await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 15000 });
    await host.locator('#connect-id').fill('CLAUDE_TEST_HOST');
    await host.locator('#allow').click();
    await guest.locator('#allow').click();
    await expect(guest.locator('#webcam-next')).toBeEnabled();
    await guest.locator('#webcam-next').click();
    await expect(host.locator('h1')).toHaveText(/Cannot continue/, { timeout: 80000 });
    await expect(host.locator('.stage')).toContainText('攝影機 1 分鐘內都沒有偵測到你的臉');
    await expect(guest.locator('h1')).toHaveText(/Cannot continue/, { timeout: 15000 });
    await expect(guest.locator('.stage')).toContainText("Your partner's camera could not be used");
    await expect(guest.locator('.stage')).toContainText('你的同伴的攝影機無法使用');
    await expect(guest.locator('[data-block-reason="partner_blocked"]')).toHaveCount(1);
    const hostRows = await sheetRows(host);
    expect(hostRows.filter((body) => body.row.reason === 'no_face')).toHaveLength(1);
    const guestTypes = await guest.evaluate(() => window.__study4.events().map((event) => event.type));
    expect(guestTypes).toContain('partner_blocked');
  } finally {
    await camera.close();
  }
});

test('with no usable camera the page asks the person to go back to Connect', async ({ browser }) => {
  for (const cond of ['IH', 'JH'] as const) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(url({ pid: `nocam-${cond}`, cond, sim: '0', facecheck: 'no', partner: 'scripted' }));
    await page.locator('#connect-id').fill('CLAUDE_TEST_NOCAM');
    await page.locator('#allow').click();
    await expect(page.locator('h1')).toHaveText(/Cannot continue/);
    await expect(page.locator('.stage')).toContainText('please go back to Prolific and return your submission.');
    await expect(page.locator('.stage')).not.toContainText('return to the survey');
    if (cond === 'JH') await expect(page.locator('.stage')).toContainText('請回到 Prolific 退回（return）這次的參與');
    await context.close();
  }
});
