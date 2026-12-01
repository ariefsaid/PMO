// @e2e-isolation: self-isolated — creates its own uniquely-named project and asset, deletes them afterwards; reads the seeded Engineer login only.
/**
 * JOB-3160 — an Engineer adds a machine row to the week's equipment hours before any hours are typed, reloads the page,
 * and the row is still there (#3160). Goal oracle: the row, not an empty week.
 */
import { test, expect } from '@playwright/test';
import { signIn, pickComboboxOption } from './helpers';
import { cleanupAll, need, PM_ID, ORG_ID, runId, serviceClient } from './support/jobFixtures';

test.setTimeout(120_000);

test('JOB-3160 an added equipment row with no hours typed is still there after a reload', async ({ page }) => {
  const admin = serviceClient('JOB-3160');
  const run = runId('eq3160');
  let projectId = ''; let assetId = '';
  try {
    projectId = need('project', await admin.from('projects').insert({ org_id: ORG_ID, name: `${run} P`, status: 'Ongoing Project', project_manager_id: PM_ID }).select('id').single()).id;
    assetId = need('asset', await admin.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: run, default_unit: 'hours' }).select('id').single()).id;
    await signIn(page, 'engineer@acme.test');
    await page.goto('/equipment?view=hours');
    await page.getByRole('button', { name: 'Add row' }).click();
    await pickComboboxOption(page, page, /^Equipment/, new RegExp(run));
    await pickComboboxOption(page, page, /^Project/, new RegExp(`${run} P$`));
    await page.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.getByRole('row', { name: new RegExp(run) }).first()).toBeVisible();
    await page.reload();
    await expect(page.getByRole('row', { name: new RegExp(run) }).first()).toBeVisible({ timeout: 20_000 });
  } finally {
    await cleanupAll(admin, [
      ['equipment_assets', 'id', assetId ? [assetId] : []],
      ['projects', 'id', projectId ? [projectId] : []],
    ]);
  }
});
