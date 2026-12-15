import { expect, test, type BrowserContext } from '@playwright/test';

// LIVE check against the real "Study 4 solo entry" receiver, test IDs only (CLAUDE_TEST_*).
// The study page's posts to the Sheets receiver are dropped inside the page (fetch patched),
// because a route block can miss the keepalive post sent while a page unloads.
const K = '58xq5vbeut';
const RUN = process.env.RUN_TAG ?? Date.now().toString(36);

async function guard(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const real = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (/script\.google\.com/.test(url) && (init?.method ?? 'GET').toUpperCase() === 'POST') return Promise.reject(new Error('blocked in test'));
      return real(input, init);
    };
    navigator.sendBeacon = () => false;
  });
  await context.route(/script\.google\.com\/macros\/s\/.*\/exec$/, (route) => route.abort());
}

test('live: link ID -> group page with ID filled in, English; reload keeps the group', async ({ browser }) => {
  test.setTimeout(120000);
  const id = `CLAUDE_TEST_L${RUN}a`;
  const a = await browser.newContext();
  await guard(a);
  const page = await a.newPage();
  await page.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}&assignmentId=A&projectId=P`);
  await page.waitForURL(/cond=I[HL]/, { timeout: 60000 });
  const cond = new URL(page.url()).searchParams.get('cond');
  console.log('first visit ->', cond);
  await expect(page.locator('#connect-id')).toHaveValue(id, { timeout: 30000 });
  const text = await page.locator('body').innerText();
  console.log('consent page has CJK:', /[㐀-鿿]/.test(text));
  expect(/[㐀-鿿]/.test(text)).toBe(false);
  await page.screenshot({ path: 'test-results/consent.png' });
  await page.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}`);
  await page.waitForURL(new RegExp(`cond=${cond}`), { timeout: 60000 });
  console.log('reload same tab -> same group');
  await a.close();
});

test('live: same ID in a new browser within 10 min, before any study page -> same group', async ({ browser }) => {
  test.setTimeout(120000);
  const id = `CLAUDE_TEST_L${RUN}b`;
  const a = await browser.newContext();
  await guard(a);
  // Stop at the hand-off: the study page is never opened, so no row can exist yet.
  await a.route(/\/study4-ar-tryon\/\?/, (route) => route.abort());
  const first = await a.newPage();
  let target = '';
  first.on('request', (r) => { if (/\/study4-ar-tryon\/\?/.test(r.url())) target = r.url(); });
  await first.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}`);
  await expect.poll(() => target, { timeout: 60000 }).not.toBe('');
  const cond = new URL(target).searchParams.get('cond');
  console.log('first ->', cond);
  await a.close();
  const b = await browser.newContext();
  await guard(b);
  const again = await b.newPage();
  await again.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=${id}`);
  await again.waitForURL(new RegExp(`cond=${cond}`), { timeout: 60000 });
  console.log('new browser -> same group', cond);
  await b.close();
});

test('live: an ID already in the IH/IL Sheets is refused', async ({ browser }) => {
  test.setTimeout(120000);
  const c = await browser.newContext();
  await guard(c);
  const used = await c.newPage();
  await used.goto(`/study4-ar-tryon/solo.html?k=${K}&participantId=xe`);
  await expect(used.locator('h1')).toHaveText('You have already taken part', { timeout: 60000 });
  console.log('refused:', await used.locator('p').first().innerText());
  await used.screenshot({ path: 'test-results/used.png' });
  await c.close();
});
