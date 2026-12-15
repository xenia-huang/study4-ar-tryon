import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

// Duo rooms: the partner's voice is heard only while both people are in the try-on store.
// Two simulated pages share a same-browser room; each page logs `partner_voice` when its voice opens or closes.

const key = JSON.parse(readFileSync('config/local.json', 'utf8')).researcherKey as string;

function url(query: Record<string, string>): string {
  const params = new URLSearchParams({ key, sim: '1', stableMs: '150', handoffMs: '60000', facecheck: 'skip', ...query });
  return `/?${params.toString()}`;
}

/** Last open/closed state this page logged for the partner's voice (null before any). */
async function voiceOpen(page: Page): Promise<boolean | null> {
  return page.evaluate(() => {
    const study = (window as unknown as { __study4: { events: () => { type: string; open?: boolean }[] } }).__study4;
    const changes = study.events().filter((event) => event.type === 'partner_voice');
    return changes.length ? !!changes[changes.length - 1].open : null;
  });
}

async function everOpen(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const study = (window as unknown as { __study4: { events: () => { type: string; open?: boolean }[] } }).__study4;
    return study.events().some((event) => event.type === 'partner_voice' && event.open);
  });
}

async function toStore(page: Page): Promise<void> {
  await expect(page.locator('#webcam-next')).toBeEnabled();
  await page.locator('#webcam-next').click();
  await page.locator('[data-tutorial-video]').evaluate((node) => {
    if (node instanceof HTMLVideoElement) node.dispatchEvent(new Event('ended'));
  });
  await page.locator('#tutorial-video-next').click();
  await expect(page.locator('#enter-store')).toBeEnabled({ timeout: 15000 });
  await page.locator('#enter-store').click();
  await expect(page.locator('[data-phase="store"]')).toBeVisible();
}

for (const cond of ['JH', 'JH-EN', 'JL']) {
  test(`${cond}: partner voice only while both are in the store`, async ({ browser }) => {
    test.setTimeout(120000);
    const context = await browser.newContext();
    const host = await context.newPage();
    const guest = await context.newPage();
    await host.setViewportSize({ width: 1366, height: 640 });
    await guest.setViewportSize({ width: 1366, height: 640 });
    const room = `vg${cond.replace('-', '').toLowerCase()}${Date.now().toString(36).slice(-4)}`;
    const shared = { cond, partner: 'live', room, signal: 'local', audio: 'on', storeMs: '300000' };
    await host.goto(url({ ...shared, pid: `vg-host-${cond}`, seat: 'host' }));
    await guest.goto(url({ ...shared, pid: `vg-guest-${cond}`, seat: 'guest' }));
    await host.locator('#allow').click();
    await guest.locator('#allow').click();
    await expect(host.locator('[data-live-status]').first()).toContainText('Connected', { timeout: 15000 });

    // Before the store: silent on both sides.
    expect(await voiceOpen(host)).toBe(false);
    expect(await voiceOpen(guest)).toBe(false);

    // Host reaches the store first: still silent while the guest is in the tutorial.
    await toStore(host);
    await host.waitForTimeout(1000);
    expect(await voiceOpen(host)).toBe(false);
    expect(await everOpen(host)).toBe(false);
    expect(await everOpen(guest)).toBe(false);

    // Both in the store: open on both sides.
    await toStore(guest);
    await expect.poll(() => voiceOpen(host)).toBe(true);
    await expect.poll(() => voiceOpen(guest)).toBe(true);

    // Host goes to the cart: silent on both sides, including the guest still in the store.
    await expect(host.locator('#finish-store')).toBeVisible();
    await host.locator('#finish-store').click();
    await host.locator('#finish-confirm').click();
    await expect(host.locator('[data-phase="cart"]')).toBeVisible();
    await expect.poll(() => voiceOpen(host)).toBe(false);
    await expect.poll(() => voiceOpen(guest)).toBe(false);

    // Back to the store from the cart: open again.
    await host.locator('#cart-back').click();
    await expect(host.locator('[data-phase="store"]')).toBeVisible();
    await expect.poll(() => voiceOpen(host)).toBe(true);
    await expect.poll(() => voiceOpen(guest)).toBe(true);

    // Both go to the cart: silent, and it stays silent through the highlights and end.
    for (const page of [guest, host]) {
      await page.locator('#finish-store').click();
      await page.locator('#finish-confirm').click();
      await expect(page.locator('[data-phase="cart"]')).toBeVisible();
    }
    await expect.poll(() => voiceOpen(host)).toBe(false);
    await expect.poll(() => voiceOpen(guest)).toBe(false);
    await context.close();
  });
}
