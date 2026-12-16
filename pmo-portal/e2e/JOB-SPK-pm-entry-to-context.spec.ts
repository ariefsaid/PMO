// @e2e-isolation: self-isolated — owns its project-manager login, project, one area, one group and the work order it creates; removes them in finally.
/**
 * JOB-SPK-pm-entry: a project manager starts from the normal work-order entry (the Work orders list), finds the project by name,
 * picks the area and group from their searchable fields, saves an SPK, goes back to the same narrowed list, reopens the SPK from
 * its row, and reaches its working areas (material, cost and workforce, documents, tasks and progress, billing) without searching
 * for the SPK again. Goal oracle: the stored row (project, title, area, group) and the areas the person lands on.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { cleanupAll, need, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea, type WorkOrderArea } from './support/workOrderArea';

test.setTimeout(240_000);

/** A choice field: the searchable picker (type to narrow, pick the option) or, on an older build, the native select. */
async function choose(page: Page, form: Locator, label: RegExp, search: string, option: string | RegExp) {
  const field = form.getByRole('combobox', { name: label });
  await expect(field).toBeVisible();
  if ((await field.evaluate((element) => element.tagName)) === 'SELECT') {
    await field.selectOption({ label: typeof option === 'string' ? option : (await field.locator('option').allTextContents()).find((text) => option.test(text)) ?? '' });
    return;
  }
  await field.click();
  const input = page.getByRole('combobox').and(page.locator('input')).last();
  if (await input.isVisible().catch(() => false)) await input.fill(search);
  await page.getByRole('option', { name: option }).first().click();
}

test('JOB-SPK-pm-entry the PM saves an SPK from the Work orders list, returns to the same list, reopens it and reaches its working areas', async ({ page }) => {
  const svc = serviceClient('JOB-SPK-pm-entry');
  const run = runId('SPKENTRY');
  const pm = await roleJobUser(svc, 'project_manager', run);
  let projectId = ''; let areaId = ''; let groupId = '';
  try {
    // The project already carries its tax setup: the PM enters only the value (the tax job has its own test).
    projectId = need('project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${run} harbour`, status: 'Ongoing Project', currency: 'USD', project_manager_id: pm.id,
      contract_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 11, tax_base_numerator: 11, tax_base_denominator: 12,
    }).select('id').single()).id as string;
    areaId = need('area', await svc.from('work_order_areas').insert({ org_id: ORG_ID, code: run.slice(-12), name: `${run} area` }).select('id').single()).id as string;
    groupId = need('group', await svc.from('work_order_groups').insert({ org_id: ORG_ID, code: run.slice(-12), name: `${run} group` }).select('id').single()).id as string;

    await pm.signIn(page);
    await page.goto('/work-orders');
    // The working list: narrowed to the drafts before the PM starts a new one.
    const pill = page.getByRole('tab', { name: 'Draft', exact: true }).or(page.getByRole('button', { name: 'Draft', exact: true })).first();
    await pill.click();
    const listUrl = page.url();

    await page.getByTestId('list-page-header').getByRole('button', { name: 'New work order', exact: true }).click();
    const form = page.getByRole('dialog');
    await choose(page, form, /Project/, run, new RegExp(`${run} harbour`));
    await form.getByLabel(/^Title/).fill(`${run} site works`);
    await form.getByTestId('wo-order-value').fill('1206');
    await choose(page, form, /^Area/, run, `${run} area`);
    await choose(page, form, /^Group/, run, `${run} group`);
    await form.getByRole('button', { name: 'Create draft' }).click();

    await expect(page).toHaveURL(/\/work-orders\/[0-9a-f-]{36}$/, { timeout: 30_000 });
    const id = page.url().split('/').pop() as string;
    await expect(page.getByTestId('record-header').getByText(`${run} site works`)).toBeVisible({ timeout: 30_000 });
    const stored = need('stored SPK', await svc.from('work_orders').select('status, project_id, title, area_id, group_id, order_value').eq('id', id).single());
    expect(stored).toMatchObject({ status: 'Draft', project_id: projectId, title: `${run} site works`, area_id: areaId, group_id: groupId });
    expect(Number(stored.order_value)).toBe(1206);

    // Back returns to the same narrowed list, which now shows the new SPK; the PM reopens it from its row.
    await page.goBack();
    await expect(page).toHaveURL(listUrl);
    await expect.poll(async () => (await pill.getAttribute('aria-selected')) ?? (await pill.getAttribute('aria-pressed'))).toBe('true');
    const row = page.getByRole('row', { name: new RegExp(`${run} site works`) });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await row.getByRole('link', { name: new RegExp(`Open .*${run}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/work-orders/${id}$`));

    // The working areas of the SPK, reached by the page's own tabs, with no new search.
    const areas: WorkOrderArea[] = ['scope', 'cost', 'material', 'documents', 'tasks', 'billing'];
    for (const area of areas) {
      await openWorkOrderArea(page, area);
      await expect(page.getByTestId('record-header').getByText(`${run} site works`)).toBeVisible();
    }

    // Back from the record returns to the same working list again.
    await page.goto(listUrl);
    await expect.poll(async () => (await pill.getAttribute('aria-selected')) ?? (await pill.getAttribute('aria-pressed'))).toBe('true');
    await expect(page.getByRole('row', { name: new RegExp(`${run} site works`) })).toBeVisible({ timeout: 30_000 });
  } finally {
    const { data: orders } = projectId ? await svc.from('work_orders').select('id').eq('project_id', projectId) : { data: [] };
    await cleanupAll(svc, [
      ['work_orders', 'id', (orders ?? []).map((order) => order.id)],
      ['projects', 'id', projectId ? [projectId] : []],
      ['work_order_areas', 'id', areaId ? [areaId] : []],
      ['work_order_groups', 'id', groupId ? [groupId] : []],
    ]);
    await pm.cleanup();
  }
});
