import { expect, test, type Page } from '@playwright/test';

// One solo link (solo.html): the receiver is mocked here, so nothing reaches the real Sheets.
const K = '58xq5vbeut';
const ENDPOINT = /script\.google\.com\/macros\/s\/.*\/exec\?action=assign/;

async function mockAssign(page: Page, answer: (id: string) => unknown): Promise<string[]> {
  const asked: string[] = [];
  await page.route(ENDPOINT, async (route) => {
    const id = new URL(route.request().url()).searchParams.get('id') ?? '';
    asked.push(id);
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer(id)) });
  });
  // The study page may post to the Sheets receiver; keep that off too.
  await page.route(/script\.google\.com\/macros\/s\/.*\/exec$/, (route) => route.abort());
  return asked;
}

async function typeId(page: Page, id: string): Promise<void> {
  await page.locator('#entry-id').fill(id);
  await page.getByRole('button', { name: 'Continue' }).click();
}

test('an ID in the link is not used: the person types it, and the typed ID goes on to the chosen group', async ({ page }) => {
  const asked = await mockAssign(page, () => ({ ok: true, result: 'assigned', cond: 'IL' }));
  await page.goto(`/solo.html?k=${K}&participantId=CLAUDE_TEST_LINK&assignmentId=x`);
  await expect(page.locator('#entry-id')).toHaveValue('');
  expect(asked).toEqual([]);
  await typeId(page, ' CLAUDE_TEST_A1 ');
  await page.waitForURL(/cond=IL/);
  const url = new URL(page.url());
  expect(url.pathname).toBe('/');
  expect(url.searchParams.get('k')).toBe(K);
  expect(url.searchParams.get('participantId')).toBe('CLAUDE_TEST_A1');
  expect(asked).toEqual(['CLAUDE_TEST_A1']);
  await expect(page.locator('#connect-id')).toHaveValue('CLAUDE_TEST_A1');
});

test('an empty or odd ID is refused before anything is sent, and there is one box', async ({ page }) => {
  const asked = await mockAssign(page, () => ({ ok: true, result: 'assigned', cond: 'IH' }));
  await page.goto(`/solo.html?k=${K}`);
  await expect(page.locator('.entry-form input')).toHaveCount(1);
  const hint = page.locator('[data-entry-hint]');
  await typeId(page, '   ');
  await expect(hint).toHaveText('Please enter your Prolific ID.');
  await typeId(page, 'CLAUDE TEST');
  await expect(hint).toContainText('no spaces');
  expect(asked).toEqual([]);
  await typeId(page, ' CLAUDE_TEST_A2 ');
  await page.waitForURL(/cond=IH/);
  expect(asked).toEqual(['CLAUDE_TEST_A2']);
});

test('used, full and a failed call each show an English message', async ({ page }) => {
  let answer: unknown = { ok: true, result: 'used' };
  await mockAssign(page, () => answer);
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A3');
  await expect(page.locator('h1')).toHaveText('You have already taken part');
  await expect(page.locator('body')).toContainText('return this study');
  answer = { ok: true, result: 'full' };
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A4');
  await expect(page.locator('h1')).toHaveText('This study is full');
  answer = { ok: false, error: 'x' };
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A5');
  await expect(page.locator('h1')).toHaveText('We could not start the study', { timeout: 20000 });
  answer = { ok: true, result: 'assigned', cond: 'IH' };
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.waitForURL(/cond=IH/);
});

test('a wrong access key stops before asking', async ({ page }) => {
  const asked = await mockAssign(page, () => ({ ok: true, result: 'assigned', cond: 'IH' }));
  await page.goto('/solo.html?k=wrong&participantId=CLAUDE_TEST_A6');
  await expect(page.locator('h1')).toHaveText('This link is not valid');
  expect(asked).toEqual([]);
});

test('when the receiver is busy the page waits and tries again, then goes on', async ({ page }) => {
  let calls = 0;
  const asked = await mockAssign(page, () => {
    calls++;
    return calls < 3 ? { ok: false, error: 'Exception: Lock timeout' } : { ok: true, result: 'assigned', cond: 'IL' };
  });
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A7');
  await expect(page.locator('p')).toContainText('Many people are starting right now');
  await page.waitForURL(/cond=IL/, { timeout: 30000 });
  expect(asked).toEqual(['CLAUDE_TEST_A7', 'CLAUDE_TEST_A7', 'CLAUDE_TEST_A7']);
});
