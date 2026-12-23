// @e2e-isolation: self-isolated — creates one uniquely named lead, deleted in afterEach; no seed row is touched.
/** QA PMO-012 — a project manager corrects the estimated value of a lead from its page, and the new value stays after a reload. */
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';
import { serviceClient, need, ok, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-QA12');
const run = uniq();
const name = `Lead value ${run}`;
let projectId = '';

test.beforeEach(async () => {
  const pm = need('manager', await admin.from('profiles').select('id, org_id').eq('email', 'pm@acme.test').single());
  projectId = need('lead', await admin.from('projects').insert({ org_id: pm.org_id, name, code: `L12${run}`.slice(0, 12), status: 'Leads', project_manager_id: pm.id, contract_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single()).id;
});

test.afterEach(async () => {
  ok('lead cleanup', await admin.from('projects').delete().eq('id', projectId));
});

test('JOB-QA12 a project manager corrects the estimated value of a lead', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  await page.goto(`/projects/${projectId}`);
  await page.getByRole('button', { name: 'Edit value' }).click();
  const value = page.getByRole('textbox', { name: 'Estimated value' });
  await expect(value).toHaveValue('100,000');
  await value.fill('250000');
  await page.getByTestId('contract-tax-treatment').selectOption('exclusive');
  await page.getByTestId('contract-tax-amount').fill('27500');
  await page.getByRole('button', { name: 'Save estimate' }).click();
  await expect(value).toBeHidden({ timeout: 20_000 });

  await expect.poll(async () => need('saved', await admin.from('projects').select('contract_value, tax_treatment, tax_amount, status').eq('id', projectId).single()))
    .toEqual({ contract_value: 250_000, tax_treatment: 'exclusive', tax_amount: 27_500, status: 'Leads' });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Edit value' }).locator('..')).toContainText('250,000', { timeout: 20_000 });
});
