// @e2e-isolation: self-isolated — disposable project, organisation list entries and job user; cleans only owned rows.
import { test, expect } from '@playwright/test';
import { serviceClient, runId, need, ORG_ID, cleanupAll } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { choose } from './support/pickerChoice';

test.setTimeout(180_000);

for (const treatment of ['exclusive', 'inclusive'] as const) {
test(`AC-SPKT-JOB-001 PM creates an SPK using project tax and organisation Area/Group (${treatment})`, async ({page, browser}, testInfo) => {
  const svc = serviceClient('SPKT');
  const run = runId('SPKT');
  const actor = await roleJobUser(svc, 'project_manager', run);
  const administrator = await roleJobUser(svc, 'administrator', run + '-admin');
  let projectId = ''; let areaId = ''; let groupId = '';
  try {
    projectId = need('project setup', await svc.from('projects').insert({
      org_id: ORG_ID, name: run, status: 'Ongoing Project', currency: 'USD',
      project_manager_id: actor.id, contract_value: 100000, tax_treatment: 'exclusive', tax_amount: 0,
      tax_rate: null, tax_base_numerator: 1, tax_base_denominator: 1,
    }).select('id').single()).id;
    areaId = need('area', await svc.from('work_order_areas').insert({org_id: ORG_ID, code: run, name: run + ' area'}).select('id').single()).id;
    groupId = need('group', await svc.from('work_order_groups').insert({org_id: ORG_ID, code: run, name: run + ' group'}).select('id').single()).id;
    await actor.signIn(page);
    await page.goto('/work-orders');
    await page.getByRole('button', {name: 'New work order', exact: true}).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', {name: /Project/}).click();
    await page.getByRole('option', {name: run, exact: true}).click();
    await dialog.getByLabel('Title', {exact: false}).fill(run + ' order');
    await dialog.getByTestId('wo-order-value').fill('1206');
    await expect(dialog.getByRole('button', {name: 'Create draft'})).toBeDisabled();
    await expect(dialog.getByRole('link', {name: /Open project tax setup/})).toHaveAttribute('href', '/projects/' + projectId + '?edit=contract-value');
    await expect(dialog.getByText(/Ask Finance/)).toBeVisible();
    await dialog.getByText(/Project tax is not configured/).scrollIntoViewIfNeeded();
    await page.screenshot({path: testInfo.outputPath('missing-project-tax.png'), fullPage: true});
    const popupPromise = page.waitForEvent('popup');
    await dialog.getByRole('link', {name: /Open project tax setup/}).click();
    const setup = await popupPromise;
    await expect(setup.getByTestId('record-header')).toContainText(run, { timeout: 30_000 });
    await expect(setup.getByRole('button', {name: /Edit contract value/i})).toHaveCount(0);
    // A separate money authority completes the existing project-level UI and SoD confirmation.
    const adminContext = await browser.newContext({baseURL: new URL(page.url()).origin});
    try {
      const adminPage = await adminContext.newPage();
      await administrator.signIn(adminPage);
      await adminPage.goto('/projects/' + projectId);
      await adminPage.getByTestId('record-header').getByRole('button', {name: 'Project actions', exact: true}).click();
      await adminPage.getByRole('menuitem', {name: /Change contract value/i}).click();
      await adminPage.getByRole('textbox', {name: /Contract value/i}).fill('100000');
      await adminPage.getByTestId('contract-tax-treatment').selectOption('exclusive');
      await adminPage.getByLabel('Nominal tax rate (%)').fill('11');
      await adminPage.getByLabel('Tax base (DPP)').fill('11/12');
      await adminPage.getByRole('button', {name: /^Save$/i}).click();
      const confirm = adminPage.getByRole('dialog');
      await expect(confirm).toContainText(/segregation of duties/i);
      await confirm.getByRole('button', {name: /record/i}).click();
      await expect(confirm).not.toBeVisible();
    } finally {
      await adminContext.close();
    }
    await setup.bringToFront();
    await setup.close();
    await page.bringToFront();
    await dialog.getByRole('button', {name: 'Refresh project tax', exact: true}).click();
    await expect(dialog.getByLabel('Title', {exact: false})).toHaveValue(run + ' order');
    await expect(dialog.getByRole('button', {name: 'Create draft'})).toBeEnabled();
    await expect(dialog.getByTestId('wo-tax-treatment')).toHaveValue('exclusive');
    await dialog.getByTestId('wo-tax-treatment').selectOption(treatment);
    await dialog.getByTestId('wo-order-value').fill('1321');
    await choose(page, dialog, /^Area/, run, `${run} area`);
    await choose(page, dialog, /^Group/, run, `${run} group`);
    await dialog.getByTestId('tax-basis').scrollIntoViewIfNeeded();
    await page.screenshot({path: testInfo.outputPath('configured-project-tax.png'), fullPage: true});
    await page.setViewportSize({width: 390, height: 844});
    await expect(dialog.getByRole('button', {name: 'Create draft'})).toBeVisible();
    await page.screenshot({path: testInfo.outputPath('configured-project-tax-phone.png'), fullPage: true});
    // The database must calculate tax even if a client submits a different amount.
    const sentTaxAmounts: unknown[] = [];
    await page.route('**/rest/v1/work_orders*', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      const payload = route.request().postDataJSON();
      const tamper = (row: Record<string, unknown>) => ({...row, tax_amount: 1});
      const changed = Array.isArray(payload) ? payload.map(tamper) : tamper(payload);
      await route.continue({postData: JSON.stringify(changed)});
      sentTaxAmounts.push(...[changed].flat().map((row) => row.tax_amount));
    });
    await dialog.getByRole('button', {name: 'Create draft'}).click();
    await expect(page).toHaveURL(/\/work-orders\/[^/]+$/);
    // Without this the check below could pass on an unchanged request.
    expect(sentTaxAmounts).toEqual([1]);
    const row = need('persisted draft', await svc.from('work_orders').select('order_value,tax_treatment,tax_amount,tax_rate,tax_base_numerator,tax_base_denominator,area_id,group_id').eq('project_id', projectId).single());
    expect(row).toMatchObject({order_value: 1321, tax_treatment: treatment, tax_amount: treatment === 'inclusive' ? 121 : 133.2, tax_rate: 11, tax_base_numerator: 11, tax_base_denominator: 12, area_id: areaId, group_id: groupId});
  } finally {
    await cleanupAll(svc, [
      ['work_orders', 'project_id', projectId ? [projectId] : []],
      ['projects', 'id', projectId ? [projectId] : []],
      ['work_order_areas', 'id', areaId ? [areaId] : []],
      ['work_order_groups', 'id', groupId ? [groupId] : []],
    ]);
    await actor.cleanup();
    await administrator.cleanup();
  }
});

}
