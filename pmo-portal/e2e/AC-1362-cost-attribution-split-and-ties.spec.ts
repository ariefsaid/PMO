// @e2e-isolation: self-isolated — creates its own uniquely-named projects, account tree (own company) and rules each run and deletes them afterwards.
/**
 * #1362: Finance keeps the cost attribution rules honest. Changing a split says, before the save, that past months change too.
 * After the ERP moves one account group under another, the list marks both rules that now match one account, by name.
 */
import { test, expect } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { signIn, requireServiceRoleKey } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const VITE_ENV = loadEnv('development', process.cwd(), 'VITE_');
const SUPABASE_URL = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_URL ?? VITE_ENV.VITE_SUPABASE_URL,
);

test.setTimeout(120_000);

let admin: SupabaseClient;
let run = '';
let projectIds: string[] = [];

const ok = <T>(step: string, r: { data: T; error: { message: string } | null }): NonNullable<T> => {
  if (r.error || r.data === null || r.data === undefined) throw new Error(`AC-1362 ${step}: ${r.error?.message ?? 'no row returned'}`);
  return r.data as NonNullable<T>;
};

/** Every account of this run's company, as [name, is_group, lft, rgt]. */
const setTree = async (tree: Array<[string, boolean, number, number]>) => {
  ok('account tree', await admin.from('erp_account_mirror').upsert(tree.map(([name, is_group, lft, rgt]) => ({
    org_id: ORG_ID, company: run, erp_name: `${run} ${name}`, account_name: name, root_type: 'Expense', report_type: 'Profit and Loss',
    is_group, account_currency: 'IDR', lft, rgt, refresh_id: crypto.randomUUID(),
  })), { onConflict: 'org_id,company,erp_name' }).select('id'));
};

test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('AC-1362 needs SUPABASE_SERVICE_ROLE_KEY: run it through scripts/e2e-local.sh, which exports it');
  admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
  run = `E2E-1362-${Date.now()}`;
  projectIds = ok('projects', await admin.from('projects').insert(['A', 'B'].map((name) => ({ org_id: ORG_ID, name: `${run} ${name}`, status: 'Ongoing Project' }))).select('id')).map((p) => p.id);
  await setTree([['Overhead', true, 1, 4], ['Rent', false, 2, 3], ['Payroll', true, 5, 8], ['Salary', false, 6, 7]]);
  for (const group of ['Overhead', 'Payroll']) {
    const rule = ok('rule', await admin.from('cost_attribution_rules').insert({
      org_id: ORG_ID, rule_key: crypto.randomUUID(), version: 1, name: `${run} ${group} rule`, match_account_group: `${run} ${group}`, effective_from: '2025-01-01', specificity: 1,
    }).select('id').single());
    ok('targets', await admin.from('cost_attribution_rule_targets').insert(projectIds.map((project_id, position) => ({
      org_id: ORG_ID, rule_id: rule.id, position, project_id, percent: position === 0 ? 60 : 40,
    }))).select('rule_id'));
  }
});

test.afterEach(async () => {
  if (!run) return;
  // Rules first: their targets restrict the deletion of a project.
  const steps = [
    await admin.from('cost_attribution_rules').delete().like('name', `${run}%`),
    await admin.from('erp_account_mirror').delete().eq('company', run),
    await admin.from('projects').delete().in('id', projectIds),
  ];
  for (const { error } of steps) if (error) throw new Error(`AC-1362 cleanup: ${error.message}`);
});

test('AC-1362 Finance reads that a changed split restates past months, saves it, and sees both rules that tie after the account tree changed', async ({ page }) => {
  const overhead = `${run} Overhead rule`;
  const payroll = `${run} Payroll rule`;
  await signIn(page, 'finance@acme.test');
  await page.goto('/administration/cost-attribution');
  const list = page.getByRole('list', { name: 'Cost attribution' });

  // 1. The warning appears with the changed split, before anything is saved.
  await page.getByRole('button', { name: `Edit ${overhead}` }).click();
  const dialog = page.getByRole('dialog');
  const restates = dialog.getByText(/also applies to past months/);
  await expect(dialog.getByLabel('Percent (project 1)')).toHaveValue('60');
  await expect(restates).toHaveCount(0);
  await dialog.getByLabel('Percent (project 1)').fill('70');
  await dialog.getByLabel('Percent (project 2)').fill('30');
  await expect(restates).toBeVisible();
  await expect(restates).toContainText('End rule');
  await dialog.getByRole('button', { name: 'Apply rule' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(list.getByRole('listitem', { name: overhead })).toContainText(`${run} A 70%`, { timeout: 20_000 });
  await expect(list.getByRole('listitem', { name: overhead })).toContainText('v2');
  await expect(list.getByText(new RegExp(`${run}.*match the same account`))).toHaveCount(0);

  // 2. The ERP moves Payroll under Overhead: both rules now match Salary with an equal score.
  await setTree([['Overhead', true, 1, 8], ['Rent', false, 2, 3], ['Payroll', true, 4, 7], ['Salary', false, 5, 6]]);
  await page.reload();
  for (const name of [overhead, payroll]) {
    await expect(list.getByRole('listitem', { name })).toContainText(`"${overhead}" and "${payroll}" match the same account (${run} Salary) with an equal score.`, { timeout: 20_000 });
  }
});
