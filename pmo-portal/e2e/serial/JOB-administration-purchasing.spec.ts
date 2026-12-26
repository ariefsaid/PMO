// @e2e-isolation: serial — temporarily changes an organisation purchase type and material request cut-off, then restores both.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';
import { userClient } from '../support/stockFixture';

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
    // Through the database: a closing time left behind makes every later request for tomorrow fail.
    if (originalCutoff !== undefined) {
      const { error } = await (await userClient('admin@acme.test')).rpc('mrq_set_cutoff', { p_cutoff: originalCutoff || null });
      expect(error).toBeNull();
    }
    await page.goto('/administration/purchase-types');
    const nameNow = page.getByTestId('purchase-type-row').first().getByLabel('Name (English)');
    await expect(nameNow).toHaveValue(/./);
    if (await nameNow.inputValue() !== originalName) {
      await nameNow.fill(originalName);
      const typeSave = page.getByRole('button', { name: 'Save changes' });
      await typeSave.click();
      await expect(typeSave).toBeHidden();
    }
  }
});
