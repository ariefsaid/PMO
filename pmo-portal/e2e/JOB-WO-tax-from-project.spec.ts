// @e2e-isolation: self-isolated — owns its job-role login, project and work order; changes no organisation-wide setting; removes owned rows in finally.
// JOB-WO-tax (#3175): the person who captures a client's work order enters only its value; the tax rate and base come
// from the project, the tax amount is calculated, and the stored order carries that basis.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

test('JOB-WO-tax the issuer creates a work order and its tax is calculated from the project basis', async ({ page }) => {
  const svc = serviceClient('JOB-WO-tax');
  const run = runId('JOBWOTAX');
  const pcm = await roleJobUser(svc, 'project_control_manager', `${run}-pcm`);
  let projectId = '';
  try {
    // PPN 11% on a base of 11/12, exclusive: 900,000,000,000 × 121/1200 = 90,750,000,000.
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} harbour`, status: 'Ongoing Project', currency: 'IDR',
      contract_value: 900_000_000_000, tax_treatment: 'exclusive', tax_amount: 90_750_000_000,
      tax_rate: 11, tax_base_numerator: 11, tax_base_denominator: 12,
    }).select('id').single()).id as string;

    await pcm.signIn(page);
    await page.goto(`/projects/${projectId}/orders`);
    await page.getByRole('button', { name: 'New work order' }).first().click();
    const form = page.getByRole('dialog');
    await form.getByLabel(/^Title/).fill(`${run} site works`);
    await form.getByTestId('wo-order-value').fill('150000000');

    // The basis is the project's, shown and not typed; the tax is calculated: 150,000,000 × 121/1200 = 15,125,000.
    await expect(form.getByLabel('Nominal tax rate (%)')).toHaveValue('11');
    await expect(form.getByLabel('Tax base (DPP)')).toHaveValue('11/12');
    await expect(form.getByTestId('wo-tax-treatment')).toHaveValue('exclusive');
    await expect(form.getByTestId('wo-tax-amount')).toHaveAttribute('readonly', '');
    await form.getByRole('button', { name: 'Create draft' }).click();

    await expect(page).toHaveURL(/\/work-orders\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    const id = page.url().split('/').pop() as string;
    await page.reload();
    await expect(page.getByRole('main').getByText(`${run} site works`, { exact: true }).first()).toBeVisible({ timeout: 20_000 });
    const { data: stored } = await svc.from('work_orders')
      .select('project_id, order_value, tax_treatment, tax_amount, tax_rate, tax_base_numerator, tax_base_denominator')
      .eq('id', id).single();
    expect(stored).toMatchObject({
      project_id: projectId, tax_treatment: 'exclusive', tax_base_numerator: 11, tax_base_denominator: 12,
    });
    expect(Number(stored?.order_value)).toBe(150_000_000);
    expect(Number(stored?.tax_amount)).toBe(15_125_000);
    expect(Number(stored?.tax_rate)).toBe(11);
  } finally {
    const { data: orders } = projectId ? await svc.from('work_orders').select('id').eq('project_id', projectId) : { data: [] };
    await cleanupAll(svc, [
      ['work_orders', 'id', (orders ?? []).map((o) => o.id)],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await pcm.cleanup();
  }
});
