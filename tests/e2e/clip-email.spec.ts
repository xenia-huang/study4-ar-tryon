import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const key = JSON.parse(readFileSync('config/local.json', 'utf8')).researcherKey as string;
const MAILER = 'https://clip-mailer.test/exec';

function url(query: Record<string, string>): string {
  const params = new URLSearchParams({ key, k: 'test-access', sim: '1', stableMs: '150', handoffMs: '60000', facecheck: 'skip', partner: 'scripted', ...query });
  return `/?${params.toString()}`;
}

/** Serve session.json with the mailer URL set (it is empty in the repo until the mailer is deployed) and no access key. */
async function withMailer(page: Page, answer: string): Promise<{ bodies: string[] }> {
  const seen = { bodies: [] as string[] };
  await page.route('**/config/session.json', async (route) => {
    const res = await route.fetch();
    const json = await res.json();
    json.clipEmail = { ...json.clipEmail, endpoint: MAILER };
    json.accessKeySha256 = '';
    await route.fulfill({ response: res, json });
  });
  await page.route(`${MAILER}**`, async (route) => {
    seen.bodies.push(route.request().postData() ?? '');
    await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: answer });
  });
  return seen;
}

async function toClips(page: Page): Promise<void> {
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
  // Try something on and start an effect so the clips page has moments.
  await page.locator('[data-item-id]').first().click();
  await page.waitForTimeout(9000);
  await page.keyboard.press('KeyE');
  const skip = page.locator('#cart-skip');
  if (await skip.isVisible({ timeout: 8000 }).catch(() => false)) await skip.click();
  await expect(page.locator('#confirm-clips')).toBeVisible({ timeout: 20000 });
}

for (const cond of ['JH', 'JL-ZH']) {
  test(`${cond}: tick clips, type an email, the ticked clips go to the mailer and count as clips`, async ({ page }) => {
    test.setTimeout(120000);
    await page.setViewportSize({ width: 1366, height: 768 });
    const seen = await withMailer(page, '{"ok":true}');
    const pid = `mail-${cond}`;
    await page.goto(url({ pid, cond, storeMs: '300000' }));
    await toClips(page);
    await expect(page.locator('#clip-email')).toBeVisible();
    await expect(page.locator('[data-clip-timeout]')).toContainText(/^(2:00|1:5\d)$/);
    await expect(page.locator('[data-save]')).toHaveCount(0);
    const picks = page.locator('[data-pick]');
    expect(await picks.count()).toBeGreaterThan(0);
    await page.locator('#send-clips').click();
    await expect(page.locator('[data-clip-mail-msg]')).toContainText('請至少勾選一段');
    await picks.nth(0).click();
    await page.locator('#clip-email').fill('not-an-email');
    await page.locator('#send-clips').click();
    await expect(page.locator('[data-clip-mail-msg]')).toContainText('請確認 email');
    await page.locator('#clip-email').fill('someone@example.com');
    await page.screenshot({ path: `test-results/clip-email-${cond}-before.png` });
    await page.locator('#send-clips').click();
    await expect(page.locator('[data-clip-mail-msg]')).toContainText('已寄出', { timeout: 15000 });
    await page.screenshot({ path: `test-results/clip-email-${cond}-sent.png` });
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.screenshot({ path: `test-results/clip-email-${cond}-sent-1080.png` });
    await page.setViewportSize({ width: 1366, height: 768 });
    await expect(page.locator('h1')).toContainText('把精彩片段寄給自己');
    expect(seen.bodies).toHaveLength(1);
    const body = JSON.parse(seen.bodies[0]);
    expect(body).toMatchObject({ action: 'clipmail', cond, pid, email: 'someone@example.com', key: 'test-access' });
    expect(body.clips).toHaveLength(1);
    expect(body.clips[0].mime).toBe('video/webm');
    expect(body.clips[0].data.length).toBeGreaterThan(1000);
    await page.locator('#confirm-clips').click();
    const done = await page.waitForFunction(([p, c]) => sessionStorage.getItem(`study4:done:${p}:${c}`), [pid, cond]);
    expect(JSON.parse(String(await done.jsonValue())).clips).toBe(1);
    const log = await page.evaluate(() => sessionStorage.getItem('study4.lastLog'));
    expect(log).not.toContain('someone@example.com');
  });
}

test('a mailer failure lets the person try again; nothing counts as saved', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await withMailer(page, '{"ok":false,"error":"quota"}');
  const pid = 'mail-fail';
  await page.goto(url({ pid, cond: 'JH', storeMs: '300000', clipsMs: '120000' }));
  await toClips(page);
  await page.locator('[data-pick]').first().click();
  await page.locator('#clip-email').fill('someone@example.com');
  await page.locator('#send-clips').click();
  await expect(page.locator('[data-clip-mail-msg]')).toContainText('寄送失敗', { timeout: 15000 });
  await expect(page.locator('#send-clips')).toBeEnabled();
  await page.locator('#confirm-clips').click();
  const done = await page.waitForFunction((p) => sessionStorage.getItem(`study4:done:${p}:JH`), pid);
  expect(JSON.parse(String(await done.jsonValue())).clips).toBe(0);
});

test('the English sites keep the download buttons', async ({ page }) => {
  test.setTimeout(120000);
  await page.setViewportSize({ width: 1366, height: 768 });
  await withMailer(page, '{"ok":true}');
  await page.goto(url({ pid: 'mail-JL', cond: 'JL', storeMs: '300000' }));
  await toClips(page);
  await expect(page.locator('[data-clip-timeout]')).toContainText(/^(1:00|0:5\d)$/);
  await expect(page.locator('#clip-email')).toHaveCount(0);
  await expect(page.locator('[data-save]').first()).toBeVisible();
});
