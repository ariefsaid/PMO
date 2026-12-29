// @e2e-isolation: self-isolated — creates its own uniquely-named asset and ledger accounts each run and deletes them with the costing afterwards; reads the seed org and its seeded finance user only.
/** #3574 — Finance sets a machine's costing without knowing an account code by heart: the ledger account is chosen from the account list. */
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';

const db = serviceClient('JOB-3574');
test.setTimeout(120_000);

let run = ''; let assetId = ''; let chosen = ''; let other = ''; let code = '';

test.beforeEach(async () => {
  run = runId('JOB3574');
  code = `58${run.slice(-4)}`;
  chosen = `${code} - ${run} plant depreciation - E2E`;
  other = `${run.slice(0, -5)} workshop repairs - E2E`;
  assetId = need('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: run, default_unit: 'hours' }).select('id').single()).id;
  ok('accounts', await db.from('erp_account_mirror').insert([chosen, other].map((name, i) => ({
    org_id: ORG_ID, company: `E2E ${run}`, erp_name: name, account_name: name, root_type: 'Expense', report_type: 'Profit and Loss',
    parent_account: null, is_group: false, account_currency: 'IDR', lft: 9100 + 2 * i, rgt: 9101 + 2 * i, refresh_id: crypto.randomUUID(),
  }))));
});
test.afterEach(async () => {
  await cleanupAll(db, [
    ['equipment_costing_settings', 'asset_id', [assetId]], ['equipment_assets', 'id', [assetId]], ['erp_account_mirror', 'company', [`E2E ${run}`]],
  ]);
});

const setting = async () => need('costing', await db.from('equipment_costing_settings').select('match_account, driver').eq('asset_id', assetId).eq('is_current', true).single());

/** The stack runs no Edge Functions, so the account list the server would send is supplied here. `null` is a failed read. */
let list: string[] | null = [];
async function serveAccountList(page: Page) {
  await page.route('**/functions/v1/external-items', async (route) => {
    if (list === null) return route.fulfill({ status: 502, json: { error: 'external-unreachable' } });
    return route.fulfill({ json: { source: 'mirror', accounts: list.map((account) => ({
      account, accountName: account, accountNumber: account === chosen ? code : null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false,
    })) } });
  });
}
async function openCosting(page: Page) {
  await page.goto(`/equipment/assets/${assetId}`);
  await page.getByRole('button', { name: 'Change costing' }).click();
  const dialog = page.getByRole('dialog', { name: /Change costing for/ });
  return { dialog, account: dialog.getByRole('combobox', { name: 'Ledger account' }) };
}

test('JOB-3574 Finance finds the ledger account by its code, and a stored account is kept when the list drops it or cannot be read', async ({ page }) => {
  list = [chosen, other];
  await serveAccountList(page);
  await signIn(page, 'finance@acme.test');

  let { dialog, account } = await openCosting(page);
  await dialog.getByRole('radio', { name: 'Actual cost by usage' }).check();
  await account.click({ timeout: 15_000 });
  await page.getByPlaceholder('Search account name or number').fill(code);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await page.getByRole('listbox').getByRole('option').click();
  await expect(account).toContainText(chosen);
  await dialog.getByRole('button', { name: 'Save costing' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  expect(await setting()).toEqual({ match_account: chosen, driver: 'units' });

  // The account left the list: it is still shown with a note, and saving another field keeps it.
  list = [other];
  ({ dialog, account } = await openCosting(page));
  await expect(account).toContainText(chosen);
  await expect(dialog.getByText('Not in the current account list.')).toBeVisible();
  await dialog.getByLabel('Share by').selectOption('fuel');
  await dialog.getByRole('button', { name: 'Save costing' }).click();
  await expect(dialog).toBeHidden({ timeout: 20_000 });
  expect(await setting()).toEqual({ match_account: chosen, driver: 'fuel' });

  // The list cannot be read: the stored account is still shown, and the person can read the list again.
  list = null;
  ({ dialog, account } = await openCosting(page));
  await expect(account).toContainText(chosen);
  await account.click();
  await expect(page.getByRole('alert').filter({ hasText: "Couldn't load" })).toBeVisible({ timeout: 30_000 });
  list = [chosen, other];
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(2);
  await expect(account).toContainText(chosen);
});
