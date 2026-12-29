// @e2e-isolation: self-isolated — owns a throwaway copy of the seeded Engineer (it signs out) and one uniquely titled expense claim, and deletes both afterwards.
/**
 * JOB-3570 — goal: a field Engineer on a phone is interrupted while filing an expense claim and loses nothing, and nobody else who uses the
 * same phone sees it. The first save reaches the server but its answer is lost; the retry after a reload leaves exactly one claim.
 */
import { test, expect, type Page } from '@playwright/test';
import { SEED_PASSWORD } from './helpers';
import { ok, need, runId, serviceClient } from './support/jobFixtures';
import { throwawayLike } from './support/throwawaySession';

const db = serviceClient('JOB-3570');
let title = '';
let engineer: Awaited<ReturnType<typeof throwawayLike>> | undefined;

test.use({ viewport: { width: 390, height: 844 } });
test.beforeEach(async () => { title = runId('interrupted-claim'); engineer = await throwawayLike('engineer@acme.test'); });
test.afterEach(async () => { ok('claims', await db.from('expense_claims').delete().eq('title', title)); await engineer?.cleanup(); });

const titleField = (page: Page) => page.getByRole('textbox', { name: 'Title' });
const restored = (page: Page) => page.getByTestId('draft-restored');
const fillClaim = async (page: Page) => {
  await titleField(page).fill(title);
  for (const [at, description, amount] of [[0, 'Taxi to site', '750000'], [1, 'Rail fare', '10000']] as const) {
    if (at > 0) await page.getByRole('button', { name: 'Add line' }).click();
    await page.getByLabel(/^Date/).nth(at).fill('2026-10-01');
    await page.getByLabel(/^Type/).nth(at).selectOption('Travel');
    await page.getByLabel(/^Description/).nth(at).fill(description);
    await page.getByRole('textbox', { name: 'Amount' }).nth(at).fill(amount);
  }
};
const expectClaimBack = async (page: Page) => {
  await expect(restored(page)).toContainText(/Your unsaved claim from .+ is back\./);
  await expect(titleField(page)).toHaveValue(title);
  await expect(page.getByLabel(/^Description/).nth(1)).toHaveValue('Rail fare');
};
const formSignIn = async (page: Page, email: string) => {
  await page.getByLabel(/email/i).fill(email);
  await page.getByLabel(/password/i).fill(SEED_PASSWORD);
  await page.getByRole('button', { name: /^sign in$/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
};

test('JOB-3570 an interrupted expense claim comes back, is stored once and is never shown to the next person', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept()); // the browser's own "leave this page?" on reload
  await engineer!.signIn(page);

  await test.step('the page is lost while typing: the claim comes back', async () => {
    await page.goto('/expenses/new');
    await fillClaim(page);
    await page.reload();
    await expectClaimBack(page);
  });

  await test.step('the save is stored but its answer is lost: the retry after a reload is the same claim', async () => {
    await page.route('**/rest/v1/rpc/create_expense_capture', async (route) => { await route.fetch(); await route.abort('connectionreset'); }, { times: 1 });
    await page.getByRole('button', { name: 'Save draft' }).click();
    // The page always holds an empty alert for announcements: wait for the one that names the failure.
    await expect(page.getByRole('alert').filter({ hasText: /\S/ }).first()).toBeVisible();
    await page.reload();
    await expectClaimBack(page);
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/expenses\/[0-9a-f-]{36}$/);
    const claims = need('stored claims', await db.from('expense_claims').select('id, expense_claim_lines(description)').eq('title', title));
    expect(claims).toHaveLength(1);
    expect(claims[0].expense_claim_lines.map((l: { description: string }) => l.description).sort()).toEqual(['Rail fare', 'Taxi to site']);
    await page.goto('/expenses/new');
    await expect(titleField(page)).toHaveValue('');
    await expect(restored(page)).toHaveCount(0);
  });

  await test.step('a sign-out on another screen removes the kept claim from the phone', async () => {
    await fillClaim(page);
    await page.goto('/expenses');
    const kept = () => page.evaluate((text) => Object.values({ ...localStorage }).filter((v) => String(v).includes(text)).length, title);
    expect(await kept()).toBe(1);
    await page.getByRole('button', { name: /account menu/i }).click();
    await page.getByRole('menuitem', { name: /^sign out$/i }).click();
    await expect(page).toHaveURL(/\/login/);
    expect(await kept()).toBe(0);
  });

  await test.step('the next person on the same phone starts with an empty claim', async () => {
    await formSignIn(page, 'pm@acme.test');
    await page.goto('/expenses/new');
    await expect(titleField(page)).toHaveValue('');
    await expect(restored(page)).toHaveCount(0);
  });
});
