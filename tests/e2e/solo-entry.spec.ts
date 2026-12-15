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

async function typeId(page: Page, first: string, again = first): Promise<void> {
  await page.locator('#entry-id').fill(first);
  await page.locator('#entry-id-again').fill(again);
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

test('empty, mismatched or odd IDs are refused before anything is sent', async ({ page }) => {
  const asked = await mockAssign(page, () => ({ ok: true, result: 'assigned', cond: 'IH' }));
  await page.goto(`/solo.html?k=${K}`);
  const hint = page.locator('[data-entry-hint]');
  await typeId(page, '', '');
  await expect(hint).toHaveText('Please enter your Connect ID.');
  await typeId(page, 'CLAUDE_TEST_A2', '');
  await expect(hint).toHaveText('Please type your Connect ID again in the second box.');
  await typeId(page, 'CLAUDE_TEST_A2', 'CLAUDE_TEST_A3');
  await expect(hint).toHaveText('The two Connect IDs do not match. Please check and type them again.');
  await typeId(page, 'CLAUDE TEST', 'CLAUDE TEST');
  await expect(hint).toContainText('no spaces');
  expect(asked).toEqual([]);
  await typeId(page, 'CLAUDE_TEST_A2', 'claude_test_a2');
  await page.waitForURL(/cond=IH/);
  expect(asked).toEqual(['CLAUDE_TEST_A2']);
});

test('used, full and a failed call each show an English message', async ({ page }) => {
  let answer: unknown = { ok: true, result: 'used' };
  await mockAssign(page, () => answer);
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A3');
  await expect(page.locator('h1')).toHaveText('You have already taken part');
  answer = { ok: true, result: 'full' };
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A4');
  await expect(page.locator('h1')).toHaveText('This study is full');
  answer = { ok: false, error: 'x' };
  await page.goto(`/solo.html?k=${K}`);
  await typeId(page, 'CLAUDE_TEST_A5');
  await expect(page.locator('h1')).toHaveText('We could not start the study');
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
