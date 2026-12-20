// @e2e-isolation: serial — temporarily changes an organisation purchase type and material request cut-off, then restores both.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';

test('an administrator updates purchasing settings and reads them back', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/purchase-types' });
  const firstRow = page.getByTestId('purchase-type-row').first();
  const name = firstRow.getByLabel('Name (English)');
  await expect(name).toBeVisible();
  const originalName = await name.inputValue();
  const editedName = `${originalName} test`;
  let originalCutoff: string | undefined;
  try {
    await name.fill(editedName);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByLabel(/Notifications/).getByText('Changes saved')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('purchase-type-row').first().getByLabel('Name (English)')).toHaveValue(editedName);
    await page.goto('/administration/material-requests');
    const cutoff = page.getByLabel('Time', { exact: true });
    await expect(cutoff).toBeVisible();
    originalCutoff = await cutoff.inputValue();
    const changedCutoff = originalCutoff === '15:30' ? '14:30' : '15:30';
    await cutoff.fill(changedCutoff);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByLabel(/Notifications/).getByText('Changes saved')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Time', { exact: true })).toHaveValue(changedCutoff);
  } finally {
    if (originalCutoff !== undefined) {
      await page.goto('/administration/material-requests');
      await page.getByLabel('Time', { exact: true }).fill(originalCutoff);
      const cutoffSave = page.getByRole('button', { name: 'Save changes' });
      if (await cutoffSave.isVisible()) { await cutoffSave.click(); await expect(cutoffSave).toBeHidden(); }
    }
    await page.goto('/administration/purchase-types');
    await page.getByTestId('purchase-type-row').first().getByLabel('Name (English)').fill(originalName);
    const typeSave = page.getByRole('button', { name: 'Save changes' });
    if (await typeSave.isVisible()) { await typeSave.click(); await expect(typeSave).toBeHidden(); }
  }
});
