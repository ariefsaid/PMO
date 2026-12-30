// @e2e-isolation: self-isolated — owns a disposable organisation, binding and logins, removed afterward.
import { test, expect, type Page } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

const db = serviceClient('MP 10.8 accounting settings');
const expenseA = '5101 - Journey direct cost';
const expenseB = '5102 - Journey direct cost';
const expenseC = '5103 - Journey direct cost';
const asset = '1301 - Journey prepaid tax';
const accounts = [expenseA, expenseB, expenseC, asset].map((account, index) => ({
  account, accountName: account, accountNumber: String(5101 + index),
  parentAccount: index === 3 ? 'Current Assets' : 'Cost of Sales',
  rootType: index === 3 ? 'Asset' : 'Expense', isGroup: false, disabled: false,
}));
let orgId = '';
let admin: Awaited<ReturnType<typeof createJobRoleUser>>;
let other: Awaited<ReturnType<typeof createJobRoleUser>>;

test.setTimeout(120_000);
test.beforeEach(async () => {
  orgId = crypto.randomUUID();
  ok('organisation', await db.from('organizations').insert({ id: orgId, name: runId('accounting-save'), built_in_roles_enabled: true, lifecycle_state: 'test' }));
  ok('binding', await db.from('external_org_bindings').insert({ org_id: orgId, external_tier: 'erpnext', site_url: 'http://localhost:1', secret_ref: `fixture-${orgId}`, status: 'active' }));
  admin = await createJobRoleUser(db, orgId, 'administrator');
  other = await createJobRoleUser(db, orgId, 'administrator');
});
test.afterEach(async () => {
  for (const actor of [admin, other].filter(Boolean)) await actor.remove();
  if (orgId) removeJobOrganization(orgId);
  admin = undefined!;
  other = undefined!;
  orgId = '';
});

async function openAccounting(page: Page, actor: typeof admin, fragment: string) {
  await page.route('**/functions/v1/external-items', async route => {
    await route.fulfill({ json: { source: 'mirror', accounts } });
  });
  await actor.signIn(page);
  await page.goto(`/administration/accounting#${fragment}`);
}
async function choose(page: Page, label: string, option: string) {
  await page.getByRole('combobox', { name: label }).click();
  await page.getByRole('option').filter({ hasText: option }).click();
}
async function stageMaterial(page: Page, account: string) {
  // The embedded map switches to cards when the panel is narrower than 760px.
  const map = page.locator('#budget-account-map');
  const row = map.getByRole('row').or(map.getByRole('listitem'))
    .filter({ has: page.getByText('Materials', { exact: true }) });
  await expect(row).toBeVisible();
  const options = row.locator('details');
  if (await options.getAttribute('open') === null) await row.getByLabel('Account options').click();
  const edit = row.getByRole('button', { name: /^Edit / });
  if (await edit.count()) await edit.click();
  else await row.getByRole('button', { name: 'Map Materials' }).click();
  await choose(page, 'ERP account', account);
  await page.getByRole('button', { name: 'Apply account' }).click();
}
async function mappings() {
  return need('read owned mappings', await db.from('budget_category_account_map').select('erp_account,is_push_target').eq('org_id', orgId).eq('category', 'Materials'));
}
async function withholding() {
  return need('read owned withholding', await db.from('organizations').select('tax_prepaid_account,pph23_prepaid_account,pph4_2_prepaid_account').eq('id', orgId).single());
}

test('Admin saves a mapping, rejects a concurrent edit, and recovers the held draft', async ({ page, browser }) => {
  await openAccounting(page, admin, 'budget-account-map');
  await stageMaterial(page, expenseA);
  expect(await mappings()).toEqual([]);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  expect(await mappings()).toEqual([]);
  await stageMaterial(page, expenseA);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(mappings).toEqual([{ erp_account: expenseA, is_push_target: true }]);
  await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);

  const context = await browser.newContext();
  try {
    const second = await context.newPage();
    await openAccounting(second, other, 'budget-account-map');
    await stageMaterial(page, expenseC);
    await stageMaterial(second, expenseB);
    await second.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(mappings).toEqual([{ erp_account: expenseB, is_push_target: true }]);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('This row changed. Undo your edit and check the latest value.')).toBeVisible();
    expect(await mappings()).toEqual([{ erp_account: expenseB, is_push_target: true }]);
    await expect(page.getByText(expenseC)).toBeVisible();
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await stageMaterial(page, expenseA);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(mappings).toEqual([{ erp_account: expenseA, is_push_target: true }]);
  } finally { await context.close(); }
});

test('Admin resets a held withholding account and then saves it', async ({ page }) => {
  await openAccounting(page, admin, 'accounting-tax');
  const original = await withholding();
  expect(original).toEqual({ tax_prepaid_account: null, pph23_prepaid_account: null, pph4_2_prepaid_account: null });
  await choose(page, 'Default account', asset);
  expect(await withholding()).toEqual(original);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  expect(await withholding()).toEqual(original);
  await choose(page, 'Default account', asset);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect.poll(withholding).toEqual({ ...original, tax_prepaid_account: asset });
  await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('combobox', { name: 'Default account' })).toContainText(asset);
});

test('Finance cannot open accounting setup to edit budget mappings and triggers no writes', async ({ page }) => {
  ok('seed mapping', await db.from('budget_category_account_map').insert({
    org_id: orgId, category: 'Materials', erp_account: expenseA, is_push_target: true,
  }));
  const finance = await createJobRoleUser(db, orgId, 'finance_manager');
  const writes: string[] = [];
  const onRequest = (request: { method(): string; url(): string }) => {
    const method = request.method();
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return;
    const url = request.url();
    if (
      url.includes('/rest/v1/budget_category_account_map')
      || url.includes('/rest/v1/rpc/write_budget_account_map_if_unchanged')
      || url.includes('/rest/v1/rpc/set_budget_push_account')
    ) {
      writes.push(`${method} ${new URL(url).pathname}`);
    }
  };
  try {
    await page.route('**/functions/v1/external-items', async route => {
      await route.fulfill({ json: { source: 'mirror', accounts } });
    });
    await finance.signIn(page);
    page.on('request', onRequest);
    await page.goto('/administration/accounting#budget-account-map');
    // Current policy (navRegistry.ts canEnterAdministrationSection) limits /administration/accounting
    // to Admin, Executive, and Operator; Finance receives AccessDenied and BudgetAccountMap does not mount.
    await expect(page.getByRole('alert').getByRole('region', { name: 'Accounting setup' })).toContainText("Administration is an Admin, Executive, or platform Operator area. You don't have access.");
    await expect(page.locator('#budget-account-map')).toHaveCount(0);
    await expect(page.getByText(expenseA)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reset', exact: true })).toHaveCount(0);
    await expect(page.getByLabel('Account options')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Map Materials' })).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(await mappings()).toEqual([{ erp_account: expenseA, is_push_target: true }]);
  } finally {
    page.off('request', onRequest);
    await finance.remove();
  }
});
