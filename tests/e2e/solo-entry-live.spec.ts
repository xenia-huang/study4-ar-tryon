import { expect, test, type BrowserContext } from '@playwright/test';

// LIVE check against the real "Study 4 solo entry" receiver, test IDs only (CLAUDE_TEST_*).
// Posts to the Sheets receiver (study rows) are blocked, so IH/IL Sheets get nothing.
const K = '58xq5vbeut';
const RUN = process.env.RUN_TAG ?? Date.now().toString(36);

async function guard(context: BrowserContext): Promise<void> {
  await context.route(/script\.google\.com\/macros\/s\/.*\/exec$/, (route) => route.abort());
}

test('live: link ID -> group page, reload keeps group, new browser within 10 min keeps group, used ID refused', async ({ browser }) => {
  test.setTimeout(120000);
  const id = `CLAUDE_TEST_L${RUN}`;
  const a = await browser.newContext();
  await guard(a);
  const page = await a.newPage();
  await page.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}&assignmentId=A&projectId=P`);
  await page.waitForURL(/cond=I[HL]/, { timeout: 60000 });
  const cond = new URL(page.url()).searchParams.get('cond');
  console.log('first visit ->', cond, page.url().replace(K, 'K'));
  await expect(page.locator('#connect-id')).toHaveValue(id, { timeout: 30000 });
  const text = await page.locator('body').innerText();
  console.log('consent page has CJK:', /[㐀-鿿]/.test(text));
  expect(/[㐀-鿿]/.test(text)).toBe(false);

  await page.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}`);
  await page.waitForURL(new RegExp(`cond=${cond}`), { timeout: 60000 });
  console.log('reload same tab -> same group');

  const b = await browser.newContext();
  await guard(b);
  const other = await b.newPage();
  await other.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}`);
  await other.waitForURL(new RegExp(`cond=${cond}`), { timeout: 60000 });
  console.log('new browser same ID within 10 min -> same group');

  const c = await browser.newContext();
  await guard(c);
  const used = await c.newPage();
  await used.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=xe`);
  await expect(used.locator('h1')).toHaveText('You have already taken part', { timeout: 60000 });
  console.log('ID already in IH/IL Sheet -> refused:', await used.locator('p').first().innerText());
  await used.screenshot({ path: 'test-results/used.png' });
  await page.screenshot({ path: 'test-results/consent.png' });
  await Promise.all([a.close(), b.close(), c.close()]);
});
