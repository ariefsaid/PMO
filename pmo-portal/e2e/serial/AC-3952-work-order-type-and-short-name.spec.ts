// @e2e-isolation: serial — adds a run-scoped entry to the organisation-wide work order type list and deletes the work order, project and entry in finally.
// AC-3952 (daily sales, standard fields): an Admin adds a work order type in Administration > Project setup. A person with the work order right
// creates a work order, gives it a short name and that type, and both are still there after a reload.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ORG_ID, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(180_000);

test('AC-3952 an Admin adds a work order type, then a project control manager sets it and a short name on a work order', async ({ page }) => {
  const svc = serviceClient('AC-3952');
  const run = runId('AC3952');
  const adminUser = await roleJobUser(svc, 'administrator', `${run}-adm`);
  const pcm = await roleJobUser(svc, 'project_control_manager', `${run}-pcm`);
  const typeLabel = `Fabrication ${run}`;
  const shortName = `Jetty ${run}`.slice(0, 40);
  let projectId = '';
  const typeCount = async () => {
    const { count, error } = await svc.from('work_order_types').select('id', { count: 'exact', head: true }).eq('org_id', ORG_ID).eq('label', typeLabel);
    if (error) throw error;
    return count;
  };

  try {
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
      contract_value: 900_000_000_000, tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 0,
    }).select('id').single()).id as string;

    // 1. The Admin adds the type. Add stages it, and only Save changes makes it available to another person.
    await adminUser.signIn(page);
    await page.goto('/administration/projects#projects-work-orders');
    const section = page.locator('#work-order-types');
    await expect(section).toBeVisible({ timeout: 30_000 });
    await section.getByLabel('New work order type').fill(typeLabel);
    await section.getByRole('button', { name: 'Add', exact: true }).click();
    expect(await typeCount()).toBe(0);
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect.poll(typeCount, { timeout: 20_000 }).toBe(1);
    await expect(section.getByText(typeLabel, { exact: true })).toBeVisible({ timeout: 20_000 });

    // 2. The person with the work order right creates a work order from the project's own tab, with the short name and the type.
    await pcm.signIn(page);
    await page.goto(`/projects/${projectId}/orders`);
    await page.getByRole('button', { name: 'New work order' }).click();
    const form = page.getByRole('dialog');
    await form.getByLabel(/^Title/).fill(`${run} site works`);
    await form.getByTestId('wo-order-value').fill('150000000');
    await form.getByLabel(/^Short name/).fill(shortName);
    await form.getByRole('combobox', { name: /^Type/ }).click();
    await page.getByRole('listbox').getByRole('option', { name: typeLabel }).click();
    await form.getByRole('button', { name: 'Create draft' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });

    // 3. After a reload the work order still shows both.
    const { data: created } = await svc.from('work_orders').select('id, short_name, work_order_type_id').eq('project_id', projectId).single();
    expect(created?.short_name).toBe(shortName);
    await page.goto(`/work-orders/${created!.id}`);
    await page.reload();
    const header = page.getByTestId('record-header');
    await expect(header.getByTestId('wo-short-name')).toHaveText(`Short name ${shortName}`, { timeout: 20_000 });
    await expect(header.getByTestId('wo-type')).toHaveText(`Type ${typeLabel}`);
  } finally {
    const { data: orders } = projectId ? await svc.from('work_orders').select('id').eq('project_id', projectId) : { data: [] };
    await cleanupAll(svc, [
      ['work_orders', 'id', (orders ?? []).map((o) => o.id)],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await svc.from('work_order_types').delete().eq('org_id', ORG_ID).eq('label', typeLabel);
    await pcm.cleanup();
    await adminUser.cleanup();
  }
});
