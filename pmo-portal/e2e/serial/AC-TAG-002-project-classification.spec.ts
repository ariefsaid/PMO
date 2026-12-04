// @e2e-isolation: serial — temporarily adds options to the org-wide project setup lists and restores them.
import { test, expect } from '@playwright/test';
import { login, pickComboboxOption, stubErpProjectSync, visibleToast } from '../helpers';
import { addBuilderFilter, builderChip } from '../support/filter-builder';

test.setTimeout(120_000);
test('AC-TAG-002 classifications persist through form, detail editing, Projects and Pipeline filters', async ({ page }) => {
  const suffix = Date.now();
  const serviceLine = `Classification-${suffix}`;
  const sector = `Sector-${suffix}`;
  const deal = `Classification deal ${suffix}`;
  const internal = `Classification internal ${suffix}`;
  const openProjectDetails = async () => {
    await page.getByRole('button', { name: 'Project details', exact: true }).click();
  };
  const removeBuilderFilter = async (field: string) => {
    await builderChip(page, field).click();
    await page.getByRole('menuitem', { name: 'Remove filter', exact: true }).click();
  };
  await login(page, 'admin@acme.test');
  await stubErpProjectSync(page);
  await page.goto('/administration/projects');
  const lines = page.getByLabel('Service lines');
  const sectors = page.getByLabel('Sectors');
  await expect(lines).toBeVisible();
  const oldLines = await lines.inputValue();
  const oldSectors = await sectors.inputValue();
  const created: string[] = [];
  try {
    await lines.fill(`${oldLines}\n${serviceLine}`);
    await sectors.fill(`${oldSectors}\n${sector}`);
    await page.getByRole('button', { name: 'Save options' }).click();
    await expect(visibleToast(page, 'Classification options saved')).toBeVisible();
    for (const [name, stage] of [[deal, 'Leads'], [internal, 'Internal Project']] as const) {
      await page.goto('/projects');
      await page.getByRole('button', { name: /new project/i }).click();
      await page.getByLabel(/Project name/).fill(name);
      await pickComboboxOption(page, page, /Client company/, 'first');
      await page.getByLabel('Origination stage').selectOption(stage);
      await expect(page.getByLabel('Service line')).toBeEnabled();
      await page.getByLabel('Service line').selectOption(serviceLine);
      await page.getByLabel('Sector').selectOption(sector);
      await page.getByLabel('Location').fill('West Java');
      await page.getByLabel('Award type').selectOption('tender');
      await page.getByLabel('Bidding entity').selectOption('consortium');
      await page.getByRole('button', { name: 'Create project' }).click();
      await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u, { timeout: 15_000 });
      created.push(name);
    }
    await page.goto('/sales?view=table');
    await addBuilderFilter(page, 'Service line', { option: serviceLine });
    await addBuilderFilter(page, 'Sector', { option: sector });
    await addBuilderFilter(page, 'Award type', { option: 'Tender' });
    await addBuilderFilter(page, 'Bidding entity', { option: 'Consortium' });
    await addBuilderFilter(page, 'Location', { operator: 'contains', text: 'West Java' });
    await expect.poll(() => new URL(page.url()).searchParams.get('location')).toBe('West Java');
    const pipelineTable = page.getByRole('table');
    const dealRow = pipelineTable.getByRole('button', { name: `Open ${deal}`, exact: true });
    await expect(dealRow).toHaveCount(1);
    await expect(dealRow).toBeVisible();
    for (const field of ['Service line', 'Sector', 'Award type', 'Bidding entity', 'Location']) {
      await removeBuilderFilter(field);
    }
    await expect(dealRow).toBeVisible();
    await dealRow.click();
    // The pipeline row opens the deal preview first (#1426); the user continues with "Open full page".
    await page.getByRole('dialog').getByRole('link', { name: 'Open full page' }).click();
    await expect(page.getByTestId('record-header')).toContainText(deal);
    // SUB-I: pre-win classification lives in the current Project details menu section, with the codes.
    const rail = page.getByTestId('project-detail-rail');
    await openProjectDetails();
    for (const value of [serviceLine, sector, 'West Java', 'Tender', 'Consortium']) await expect(rail.getByText(value, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Edit$/ }).click();
    const edit = page.getByRole('dialog');
    await edit.getByLabel('Location').fill('Bali');
    await edit.getByLabel('Award type').selectOption('direct');
    await edit.getByRole('button', { name: 'Save project' }).click();
    await expect(edit).not.toBeVisible();
    await page.reload();
    await openProjectDetails();
    await expect(rail.getByText('Bali', { exact: true })).toBeVisible();
    await expect(rail.getByText('Direct award', { exact: true })).toBeVisible();
    await page.goto('/projects?view=table');
    await addBuilderFilter(page, 'Service line', { option: serviceLine });
    await expect(page.getByText(internal, { exact: true })).toBeVisible();
    await removeBuilderFilter('Service line');
    await expect(page.getByText(internal, { exact: true })).toBeVisible();
    await addBuilderFilter(page, 'Location', { operator: 'contains', text: 'Bali' });
    await expect.poll(() => new URL(page.url()).searchParams.get('location')).toBe('Bali');
    await expect(page.getByText(internal, { exact: true })).toHaveCount(0);
    await removeBuilderFilter('Location');
    await expect(page.getByText(internal, { exact: true })).toBeVisible();
  } finally {
    // Retiring the synthetic options preserves the rows' recorded classifications.
    await page.goto('/administration/projects');
    await page.getByLabel('Service lines').fill(oldLines);
    await page.getByLabel('Sectors').fill(oldSectors);
    await page.getByRole('button', { name: 'Save options' }).click();
    await expect(visibleToast(page, 'Classification options saved')).toBeVisible();
    for (const name of created) {
      await page.goto(name === deal ? '/sales?view=table' : '/projects?view=table');
      await page.getByText(name, { exact: true }).click();
      if (name === deal) await page.getByRole('dialog').getByRole('link', { name: 'Open full page' }).click();
      // The record menu is "Project actions" (the list's is "Export and import"). Wait for
      // the detail record to load and scope the archive menu to its header before opening it.
      const recordHeader = page.getByTestId('record-header');
      await expect(recordHeader).toContainText(name);
      const actions = recordHeader.getByRole('button', { name: 'Project actions', exact: true });
      await expect(actions).toBeEnabled();
      await actions.click();
      const actionMenu = page.getByRole('menu', { name: 'Project actions' });
      await expect(actionMenu).toBeVisible();
      await actionMenu.getByRole('menuitem', { name: 'Archive', exact: true }).click();
      await page.getByRole('alertdialog').getByRole('button', { name: /archive project/i }).click();
      await expect(page.getByRole('alertdialog')).not.toBeVisible();
    }
  }
});
