import { expect, test, type Page } from '@playwright/test';

// One duo link (duo.html): the receiver is mocked here, so nothing reaches the real Sheets.
const K = '58xq5vbeut';
const DUO_ENDPOINT = 'https://script.google.com/macros/s/DUO_TEST/exec';

async function withDuoEndpoint(page: Page): Promise<void> {
  await page.route(/config\/session\.json/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, body: JSON.stringify({ ...body, duoEntryEndpoint: DUO_ENDPOINT }) });
  });
}

async function mockDuo(page: Page, rooms: Record<string, string>): Promise<URL[]> {
  const asked: URL[] = [];
  await page.route(/script\.google\.com\/macros\/s\/DUO_TEST\/exec\?/, async (route) => {
    const url = new URL(route.request().url());
    asked.push(url);
    const q = url.searchParams;
    const body = q.get('action') === 'room'
      ? { ok: true, cond: rooms[q.get('room') ?? ''] ?? '' }
      : { ok: true, result: 'assigned', cond: 'JL', room: 'ab12cd' };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  });
  // The study page may post to the Sheets receiver; keep that off too.
  await page.route(/script\.google\.com\/macros\/s\/.*\/exec$/, (route) => route.abort());
  return asked;
}

test('the duo link asks kind=duo and opens the chosen group in its room', async ({ page }) => {
  await withDuoEndpoint(page);
  const asked = await mockDuo(page, {});
  await page.goto(`/duo.html?k=${K}`);
  await expect(page.locator('.entry-card, #app')).toContainText('friend');
  await page.locator('#entry-id').fill('CLAUDE_TEST_D1');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.waitForURL(/cond=JL/);
  const url = new URL(page.url());
  expect(url.searchParams.get('room')).toBe('ab12cd');
  expect(url.searchParams.get('partner')).toBe('live');
  expect(url.searchParams.get('participantId')).toBe('CLAUDE_TEST_D1');
  expect(asked[0].searchParams.get('kind')).toBe('duo');
});

test('a duo link with no endpoint set says so and asks nothing', async ({ page }) => {
  await page.route(/config\/session\.json/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({ response, body: JSON.stringify({ ...body, duoEntryEndpoint: '' }) });
  });
  await page.goto(`/duo.html?k=${K}`);
  await expect(page.locator('h1')).toHaveText('Something went wrong');
});

test("the friend's room link asks for the inviting friend's Connect ID; the host's page does not", async ({ page }) => {
  await page.route(/script\.google\.com\/macros\/s\/.*\/exec/, (route) => route.abort());
  await page.goto(`/?k=${K}&cond=JL&room=ab12cd&partner=live&entry=1&sim=1`);
  await expect(page.locator('label[for="connect-id"]')).toHaveText("Your friend's Connect ID");
  await expect(page.locator('.consent-side')).toContainText('You do not need a CloudResearch account.');
  await page.goto(`/?k=${K}&cond=JL&room=ab12cd&partner=live&entry=1&sim=1&hostid=CLAUDE_TEST_HOST`);
  await expect(page.locator('#connect-id')).toHaveValue('CLAUDE_TEST_HOST');
  await expect(page.locator('.consent-side')).toContainText('already filled in');
  await page.goto(`/?k=${K}&cond=JL&room=ab12cd&partner=live&entry=1&sim=1&participantId=CLAUDE_TEST_D2&hostid=OTHER`);
  await expect(page.locator('#connect-id')).not.toHaveValue('OTHER');
  await expect(page.locator('label[for="connect-id"]')).toHaveText('Your Connect ID');
  await expect(page.locator('.consent-side')).not.toContainText('invited you');
});
