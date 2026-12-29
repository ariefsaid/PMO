// @e2e-isolation: read-only — a seeded Admin opens Administration with one of its own code files held back or refused; no write.
import { test, expect, type Page, type Route } from '@playwright/test';
import { signIn } from './helpers';

/**
 * #3289 — a page shows its heading without waiting for the repository files that it owns.
 *
 * The page and all its repository files were one wait, so one slow file held the heading of Administration back. Now only the
 * part that reads through the file waits, in the loading state it already has. A file that does not download still ends at the
 * reload message.
 */
// A service worker that already holds the files would answer the open itself, and the hold would silently not happen.
test.use({ serviceWorkers: 'block' });

/** The repository's own file: the source path on the dev server, the chunk name in a build. */
const repositoryFile = (name: string) => new RegExp(`(/src/lib/repositories/${name}\\.ts|/assets/${name}-[\\w-]+\\.js)(\\?.*)?$`);

async function hold(page: Page, name: string) {
  const held: Route[] = [];
  await page.route(repositoryFile(name), (route) => { held.push(route); });
  return { count: () => held.length, release: async () => { await page.unroute(repositoryFile(name)); for (const route of held) await route.continue(); } };
}

function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => { errors.push(error.message); });
  return errors;
}

test('an Admin sees the Users page and its people while a repository file it does not need yet is late', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const errors = pageErrors(page);
  const late = await hold(page, 'issueClosingReport');

  await page.goto('/administration');
  await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /admin@acme\.test/ }).first()).toBeVisible();
  // Without this the journey proves nothing: the file was asked for with the page, and it is still on its way.
  expect(late.count()).toBeGreaterThan(0);

  await late.release();
  await expect(page.getByRole('heading', { level: 1, name: 'Users' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('an Admin sees the Exchange rates heading while the file with the rate reads is late, then the rates', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const errors = pageErrors(page);
  const late = await hold(page, 'fxRates');

  await page.goto('/administration/exchange-rates');
  await expect(page.getByRole('heading', { level: 1, name: 'Exchange rates' })).toBeVisible();
  await expect.poll(late.count).toBeGreaterThan(0);

  await late.release();
  await expect(page.getByTestId('administration-panel-exchange-rates').getByRole('table')).toBeVisible();
  expect(errors).toEqual([]);
});

test('a repository file that does not download still ends at the reload message, and Reload brings the page back', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  await page.route(repositoryFile('fxRates'), (route) => route.abort());

  await page.goto('/administration/exchange-rates');
  // Three attempts, the one reload that the app does by itself, and three attempts again.
  await expect(page.getByRole('heading', { name: 'This page did not load' })).toBeVisible({ timeout: 20_000 });

  await page.unroute(repositoryFile('fxRates'));
  await page.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Exchange rates' })).toBeVisible();
  await expect(page.getByTestId('administration-panel-exchange-rates').getByRole('table')).toBeVisible();
});
