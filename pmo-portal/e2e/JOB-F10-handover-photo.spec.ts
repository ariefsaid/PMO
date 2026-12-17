// @e2e-isolation: self-isolated — unique item and locations per run; the posted stock ledger is append-only, so every code carries a per-run suffix.
/**
 * JOB-F10 — proof of handover photos (#2523). The storekeeper (material control) moves stock to a site location and attaches a photo of the
 * handover before posting.
 * Goal oracle: after reload the posted transfer shows the photo among its attachments.
 */
import { test, expect } from '@playwright/test';
import { roleJobUser } from './support/roleJobUser';
import { runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { keeperOf, makeItem, makeWarehouse, postReceive, runSuffix, userClient } from './support/stockFixture';
import { chooseItem } from './support/stockUi';
import { pickComboboxOption, exactly } from './helpers';

test.setTimeout(180_000);
const photo = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

test('JOB-F10 a handover photo attached to a transfer stays on the posted record', async ({ page }) => {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const item = await makeItem(admin, sfx, 'PIPE');
  const central = await makeWarehouse(admin, sfx, 'CEN', 'central');
  const site = await makeWarehouse(admin, sfx, 'SITE', 'site');
  await postReceive(admin, central.id, item.id, '10');
  // The storekeeper does the handover; an Admin names them keeper of both locations.
  const keeper = await roleJobUser(serviceClient('JOB-F10'), 'storekeeper', runId('f10-sk'));
  try {
  for (const wh of [central, site]) await keeperOf(admin, wh.id, keeper.id);

  await keeper.signIn(page);
  await page.goto('/stock/new/transfer');
  await pickComboboxOption(page, page, /^From warehouse/, exactly(central.name));
  await pickComboboxOption(page, page, /^To warehouse/, exactly(site.name));
  await chooseItem(page, item.code);
  await page.getByLabel(/^Quantity/).fill('10');
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });

  await page.getByRole('button', { name: 'Attachments', exact: true }).click();
  await page.getByLabel('Choose file').setInputFiles({ name: 'handover.png', mimeType: 'image/png', buffer: photo });
  await page.getByLabel(/Label \(optional\)/).fill('Unloading photo');
  await page.getByRole('button', { name: 'Upload attachment' }).click();
  await expect(page.getByRole('button', { name: 'Unloading photo', exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Post', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page.getByText('Posted', { exact: true }).first()).toBeVisible({ timeout: 20_000 });

  await page.reload();
  await page.getByRole('button', { name: 'Attachments', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Unloading photo', exact: true })).toBeVisible({ timeout: 20_000 });
  } finally {
    const own = `select id from stock_documents where created_by = '${keeper.id}'`;
    sqlAsOwner(`delete from stock_ledger where document_id in (${own}); delete from stock_document_lines where document_id in (${own}); delete from stock_documents where created_by = '${keeper.id}'; delete from stock_warehouse_keepers where user_id = '${keeper.id}';`);
    await keeper.cleanup();
  }
});
