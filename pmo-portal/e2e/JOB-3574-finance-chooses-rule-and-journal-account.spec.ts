// @e2e-isolation: self-isolated — creates its own uniquely-named ledger accounts, project, rule and journal each run and deletes them afterwards; reads the seed org, its ERPNext binding and its seeded finance user only.
/** #3574 — Finance writes a journal line and a cost attribution rule without knowing an account code by heart: the account is chosen from the account list. */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { openAppPath, pickComboboxOption, signIn } from './helpers';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';

const db = serviceClient('JOB-3574');
test.setTimeout(150_000);

let run = ''; let company = ''; let code = ''; let chosen = ''; let other = ''; let projectId = '';
/** The stack runs no Edge Functions, so the account list the server would send is supplied here. `null` is a failed read. */
let list: string[] | null = [];

test.beforeEach(async ({ page }) => {
  run = runId('JOB3574J');
  code = `57${run.slice(-4)}`;
  chosen = `${run} bank charges - E2E`;
  other = `${run} main bank - E2E`;
  list = [chosen, other];
  // A journal is checked against the chart of the company the organisation's ERPNext connection names.
  const binding = need('binding', await db.from('external_org_bindings').select('config').eq('org_id', ORG_ID).eq('external_tier', 'erpnext').single());
  company = (binding.config as { company: string }).company;
  ok('accounts', await db.from('erp_account_mirror').insert([chosen, other].map((name, i) => ({
    org_id: ORG_ID, company, erp_name: name, account_name: name, account_number: name === chosen ? code : null, root_type: 'Expense', report_type: 'Profit and Loss',
    parent_account: null, is_group: false, account_currency: 'IDR', lft: 9200 + 2 * i, rgt: 9201 + 2 * i, refresh_id: crypto.randomUUID(),
  }))));
  projectId = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project' }).select('id').single()).id;
  await page.route('**/functions/v1/external-items', async (route) => {
    if (list === null) return route.fulfill({ status: 502, json: { error: 'external-unreachable' } });
    return route.fulfill({ json: { source: 'mirror', accounts: list.map((account) => ({
      account, accountName: account, accountNumber: account === chosen ? code : null, parentAccount: null, rootType: 'Expense', isGroup: false, disabled: false,
    })) } });
  });
});
test.afterEach(async () => {
  const { data: journals } = await db.from('journal_entries').select('id').like('memo', `${run}%`);
  await cleanupAll(db, [
    ['journal_entries', 'id', (journals ?? []).map((j) => j.id)],
    ['cost_attribution_rules', 'name', [`${run} rule`, `${run} rule 2`]],
    ['projects', 'id', [projectId]],
    ['erp_account_mirror', 'erp_name', [chosen, other]],
  ]);
});

async function chooseByNumber(page: Page, account: Locator) {
  await account.click({ timeout: 15_000 });
  await page.getByPlaceholder('Search account name or number').fill(code);
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1);
  await page.getByRole('listbox').getByRole('option').click();
  await expect(account).toContainText(chosen);
}
async function readListAgain(page: Page, account: Locator) {
  await expect(account).toContainText(chosen);
  await account.click();
  await expect(page.getByRole('alert').filter({ hasText: "Couldn't load" })).toBeVisible({ timeout: 30_000 });
  list = [chosen, other];
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(2);
  await page.keyboard.press('Escape');
  await expect(account).toContainText(chosen);
}

test('JOB-3574 Finance finds a journal line account by its number, and a stored account is kept when the list drops it or cannot be read', async ({ page }) => {
  const memo = `${run} bank fee`;
  const lineAccounts = async () => {
    const entry = need('journal', await db.from('journal_entries').select('id, status').eq('memo', memo).single());
    const lines = need('lines', await db.from('journal_entry_lines').select('account').eq('journal_id', entry.id).order('line_no'));
    return { status: entry.status, accounts: lines.map((l) => l.account) };
  };
  const line = (form: Locator, n: number) => form.getByRole('group', { name: `Line ${n}` });
  const account = (form: Locator, n: number) => line(form, n).getByRole('combobox', { name: 'Account' });
  const editDraft = async () => {
    await openAppPath(page, '/journals');
    await page.getByRole('button', { name: new RegExp(`Open ${memo}`) }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Edit', exact: true }).click();
    return page.getByRole('dialog', { name: 'Edit journal' });
  };
  await signIn(page, 'finance@acme.test');
  await openAppPath(page, '/journals');
  await page.getByRole('button', { name: 'New journal' }).click();
  let form = page.getByRole('dialog', { name: 'New journal' });
  await form.getByLabel(/Memo/).fill(memo);
  await chooseByNumber(page, account(form, 1));
  await line(form, 1).getByLabel(/^Debit/).fill('10');
  await pickComboboxOption(line(form, 2), page, /^Account$/, new RegExp(other));
  await line(form, 2).getByLabel(/^Credit/).fill('10');
  await form.getByRole('button', { name: 'Save draft' }).click();
  await expect(form).toBeHidden({ timeout: 20_000 });
  expect(await lineAccounts()).toEqual({ status: 'draft', accounts: [chosen, other] });

  // The account left the list: it is still shown with a note, and saving the draft keeps it.
  list = [other];
  form = await editDraft();
  await expect(account(form, 1)).toContainText(chosen);
  await expect(line(form, 1).getByText('Not in the current account list.')).toBeVisible();
  await line(form, 1).getByRole('textbox', { name: 'Label' }).fill('Fee');
  await form.getByRole('button', { name: 'Save draft' }).click();
  await expect(form).toBeHidden({ timeout: 20_000 });
  expect(await lineAccounts()).toEqual({ status: 'draft', accounts: [chosen, other] });

  // The list cannot be read: the account is still shown, the list can be read again, and the ledger check accepts the journal.
  list = null;
  form = await editDraft();
  await readListAgain(page, account(form, 1));
  await form.getByRole('button', { name: 'Submit' }).click();
  await expect(form).toBeHidden({ timeout: 20_000 });
  expect(await lineAccounts()).toEqual({ status: 'submitted', accounts: [chosen, other] });
});

test('JOB-3574 Finance finds a cost rule account by its number, and a stored account is kept when the list drops it or cannot be read', async ({ page }) => {
  const name = `${run} rule`;
  const stored = async (ruleName: string) => need('rule', await db.from('cost_attribution_rules').select('match_account').eq('name', ruleName).eq('is_current', true).single()).match_account;
  const dialog = page.getByRole('dialog');
  const account = dialog.getByRole('combobox', { name: /^ERP account/ });
  const apply = async () => {
    await dialog.getByRole('button', { name: 'Apply rule' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
  };
  const row = (ruleName: string) => page.getByRole('list', { name: 'Cost attribution' }).getByRole('listitem', { name: ruleName, exact: true });

  await signIn(page, 'finance@acme.test');
  await page.goto('/administration/cost-attribution');
  await page.getByRole('button', { name: 'Add rule' }).first().click();
  await dialog.getByLabel(/Rule name/).fill(name);
  await chooseByNumber(page, account);
  await dialog.getByLabel(/Applies from/).fill('2025-01-01');
  await pickComboboxOption(dialog, page, /^Project/, new RegExp(`${run} project`));
  await apply();
  await expect(row(name)).toContainText(chosen, { timeout: 20_000 });
  await expect.poll(() => stored(name)).toBe(chosen);

  // The account left the list: it is still shown with a note, and saving another field keeps it.
  list = [other];
  await page.reload();
  await page.getByRole('button', { name: `Edit ${name}` }).click();
  await expect(account).toContainText(chosen);
  await expect(dialog.getByText('Not in the current account list.')).toBeVisible();
  await dialog.getByLabel(/Rule name/).fill(`${name} 2`);
  await apply();
  await expect(row(`${name} 2`)).toContainText('v2', { timeout: 20_000 });
  expect(await stored(`${name} 2`)).toBe(chosen);

  // The list cannot be read: the stored account is still shown, and the person can read the list again.
  list = null;
  await page.reload();
  await page.getByRole('button', { name: `Edit ${name} 2` }).click();
  await readListAgain(page, account);
});
