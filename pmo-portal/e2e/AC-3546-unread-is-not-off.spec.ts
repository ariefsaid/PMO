// @e2e-isolation: self-isolated — holds and fails reads in the browser; the one write is its own uniquely-named item, warehouse and receipt (the ledger is append-only).
/**
 * AC-3546 — a part whose read is open or failed keeps its place, names what failed and offers Retry; it is never shown
 * as off, empty or missing. A record that does not exist says so, without blaming the connection.
 * Goal oracle: after the read answers again, one press of Retry brings the part back without a reload.
 */
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';
import { makeItem, makeWarehouse, postReceive, runSuffix, userClient } from './support/stockFixture';

test.setTimeout(120_000);
const SLOW = { timeout: 30_000 };
const NOBODY = '99999999-0000-4000-8000-000000000001';

/** Fails (or holds) the matching GET and POST reads until `restore` is called. */
async function breakReads(page: Page, url: string, how: 'fail' | 'hold') {
  let broken = true;
  let open!: () => void;
  const gate = new Promise<void>((resolve) => { open = resolve; });
  await page.route(url, async (route) => {
    if (!broken || !['GET', 'POST'].includes(route.request().method())) return route.fallback();
    if (how === 'fail') return route.fulfill({ status: 500, json: { message: 'down' } });
    await gate;
    return route.fallback();
  });
  return () => { broken = false; open(); };
}
const ORG = '**/rest/v1/organizations?*';
const main = (page: Page) => page.locator('main');

test('AC-3546 stock names a failed organisation setting and brings its parts back on Retry', async ({ page }) => {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const item = await makeItem(admin, sfx, 'U');
  const site = await makeWarehouse(admin, sfx, 'UNR', 'site');
  await postReceive(admin, site.id, item.id, '5', '25');
  await signIn(page, 'admin@acme.test');
  const restore = await breakReads(page, ORG, 'fail');
  await page.goto(`/stock?warehouse=${site.id}`);
  const reservations = main(page).getByText('The reservation setting could not be loaded, so free and reserved quantities are not shown.');
  await expect(reservations).toBeVisible(SLOW);
  await expect(main(page).getByText('Stock transfer settings could not be loaded.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Stock transfers' })).toBeVisible();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'The work-order transfer setting could not be loaded. Retry' })).toBeVisible();
  restore();
  await page.getByRole('menuitem', { name: 'The work-order transfer setting could not be loaded. Retry' }).click();
  await page.getByRole('button', { name: 'More', exact: true }).click();
  await expect(page.getByRole('menuitem', { name: 'Move leftover to another work order' })).toBeVisible(SLOW);
  await page.keyboard.press('Escape');
  await page.getByRole('alert').filter({ hasText: 'The reservation setting' }).getByRole('button', { name: 'Retry' }).click();
  await expect(reservations).toHaveCount(0);
});

test('AC-3546 crews, purchase types and the work-order transfer name a failed setting', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const restore = await breakReads(page, ORG, 'fail');
  await page.goto('/crews');
  const loans = page.getByTestId('crew-loans');
  await expect(loans.getByText('The crew loans setting could not be loaded.')).toBeVisible(SLOW);
  await expect(page.getByRole('tab', { name: 'Attendance rate' })).toBeVisible();
  const restoreTypes = await breakReads(page, '**/rest/v1/org_purchase_type_settings?*', 'fail');
  await page.goto('/administration/purchase-types');
  const types = main(page).getByText('Purchase types could not be loaded.');
  await expect(types).toBeVisible(SLOW);
  restoreTypes();
  await main(page).getByRole('button', { name: 'Retry' }).click();
  await expect(types).toHaveCount(0, SLOW);
  await expect(page.getByTestId('purchase-type-row').first()).toBeVisible();
  await page.goto('/stock/work-order-transfer');
  const failed = main(page).getByText('The work-order transfer setting could not be loaded.');
  await expect(failed).toBeVisible(SLOW);
  await expect(main(page).getByText('Work-order transfers are off')).toHaveCount(0);
  restore();
  await page.getByRole('alert').filter({ hasText: 'The work-order transfer setting' }).getByRole('button', { name: 'Retry' }).click();
  await expect(failed).toHaveCount(0, SLOW);
  await expect(page.getByRole('combobox', { name: /From work order/ })).toBeVisible(SLOW);
});

test('AC-3546 the work-order transfer waits for its setting and never says off meanwhile', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const restore = await breakReads(page, ORG, 'hold');
  await page.goto('/stock/work-order-transfer');
  await expect(main(page).getByTestId('liststate-loading')).toBeVisible(SLOW);
  await expect(main(page).getByText('Work-order transfers are off')).toHaveCount(0);
  restore();
  await expect(page.getByRole('combobox', { name: /From work order/ })).toBeVisible(SLOW);
});

test('AC-3546 the equipment figures load and fail in their own place', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const hold = await breakReads(page, '**/rest/v1/rpc/equipment_metrics*', 'hold');
  await page.goto('/equipment/availability');
  const figures = page.getByRole('region', { name: 'This month' });
  await expect(figures.getByTestId('liststate-loading')).toBeVisible(SLOW);
  await expect(page.getByText('Nothing here yet')).toHaveCount(0);
  hold();
  await expect(figures.getByRole('table')).toBeVisible(SLOW);
  const restore = await breakReads(page, '**/rest/v1/rpc/equipment_metrics*', 'fail');
  await page.reload();
  await expect(figures.getByText('Metrics for this period could not be loaded.')).toBeVisible(SLOW);
  await expect(page.getByText('Nothing here yet')).toHaveCount(0);
  restore();
  await figures.getByRole('button', { name: 'Retry' }).click();
  await expect(figures.getByRole('table')).toBeVisible(SLOW);
});

test('AC-3546 the profile keeps its email card, and the project form its two fields, with Retry', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  const restoreEmail = await breakReads(page, '**/rest/v1/email_user_prefs?*', 'fail');
  await page.goto('/settings/profile');
  const card = page.getByRole('region', { name: 'Email notifications' });
  await expect(card.getByText('Your email setting could not be loaded.')).toBeVisible(SLOW);
  restoreEmail();
  await card.getByRole('button', { name: 'Try again' }).click();
  await expect(card.getByRole('switch')).toBeVisible(SLOW);

  const restoreOptions = await breakReads(page, ORG, 'fail');
  await page.goto('/projects/new');
  await page.getByRole('textbox', { name: /^Project name/ }).fill('Kept while the options are read again');
  await expect(page.getByText('Options could not be loaded.')).toHaveCount(2, SLOW);
  restoreOptions();
  await page.locator('p, div, span').filter({ hasText: /^Options could not be loaded\. ?Retry$/ }).getByRole('button', { name: 'Retry' }).first().click();
  await expect(page.getByText('Options could not be loaded.')).toHaveCount(0, SLOW);
  await expect(page.getByLabel('Service line')).toBeEnabled();
  await expect(page.getByRole('textbox', { name: /^Project name/ })).toHaveValue('Kept while the options are read again');
});

test('AC-3546 a record that does not exist is not reported as a connection problem', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  for (const [path, title] of [
    [`/material-requests/${NOBODY}`, 'Request not found'],
    [`/material-requests/${NOBODY}/edit`, 'Request not found'],
    [`/subcontract-certificates/${NOBODY}`, 'Certificate not found'],
  ]) {
    await page.goto(path);
    await expect(main(page).getByText(title)).toBeVisible(SLOW);
    await expect(main(page).getByText(/connection/i)).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: /retry|try again/i })).toHaveCount(0);
  }
});

test('AC-3546 the checkpoint list keeps the keyboard after a removal and says its limit', async ({ page }) => {
  await signIn(page, 'admin@acme.test');
  await page.goto('/administration/projects#projects-site');
  const list = page.locator('#site-checkpoints');
  const add = list.getByRole('button', { name: 'Add checkpoint' });
  await expect(add).toBeEnabled(SLOW);
  await add.focus();
  for (let i = await list.getByTestId(/^checkpoint-item-/).count(); i < 12; i += 1) await page.keyboard.press('Enter');
  await expect(add).toBeDisabled();
  await expect(list.getByText('At most 12 checkpoints.')).toBeVisible();
  await expect(list.getByTestId('checkpoint-item-11').getByLabel('Name')).toBeFocused();
  const remove = (row: number) => list.getByTestId(`checkpoint-item-${row}`).getByRole('button', { name: 'Remove' });
  await remove(4).focus();
  await page.keyboard.press('Enter');
  await expect(list.getByTestId(/^checkpoint-item-/)).toHaveCount(11);
  await expect(remove(4)).toBeFocused();
});
