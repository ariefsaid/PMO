// @e2e-isolation: self-isolated — unique item, vendor company and locations per run; the posted stock ledger is append-only, so every code carries a per-run suffix.
/**
 * AC-SVL-012 — a vendor location in Stock setup, material sent out to it and back (#2683).
 * Goal oracle: while the pipe is out, the on-hand screen shows it AT the vendor (named); after the return the vendor holds none and the warehouse is whole again.
 */
import { test, expect, type Page } from '@playwright/test';
import { signIn, pickComboboxOption, exactly } from './helpers';
import { makeItem, makeWarehouse, postReceive, runSuffix, userClient } from './support/stockFixture';
import { expectOnHand, filterWarehouse, onHandCell, chooseItem } from './support/stockUi';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';

test.setTimeout(180_000);

// stockUi.postTransfer still calls selectOption on the two warehouse fields, which are searchable pickers now; this copy picks them.
async function postTransfer(page: Page, from: { code: string; name: string }, to: { code: string; name: string }, itemCode: string, qty: string) {
  await page.goto('/stock/new/transfer');
  await pickComboboxOption(page, page, /^From warehouse/, exactly(from.name), from.code);
  await pickComboboxOption(page, page, /^To warehouse/, exactly(to.name), to.code);
  await chooseItem(page, itemCode);
  await page.getByLabel(/^Quantity/).fill(qty);
  await page.getByRole('button', { name: 'Post stock transfer' }).click();
  await page.getByRole('dialog', { name: 'Post this stock transfer?' }).getByRole('button', { name: 'Post', exact: true }).click();
  await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
}

test('AC-SVL-012 pipe sent to a vendor location shows at the vendor, and comes back', async ({ page }) => {
  const sfx = runSuffix();
  const admin = await userClient('admin@acme.test');
  const item = await makeItem(admin, sfx, 'PIPE');
  const warehouse = await makeWarehouse(admin, sfx, 'WH', 'central');
  const company = await admin.from('companies').insert({ name: `E2E Coater ${sfx}`, type: 'Vendor' }).select('id, name').single();
  expect(company.error).toBeNull();
  await postReceive(admin, warehouse.id, item.id, '20');

  await installJobTap(page);
  await signIn(page, 'admin@acme.test');
  await page.goto('/stock/setup?tab=warehouses');
  await page.getByRole('button', { name: 'New warehouse' }).first().click();
  await page.getByRole('textbox', { name: /^Code/ }).fill(`E2E-VND${sfx}`);
  await page.getByRole('textbox', { name: /^Name/ }).fill(`E2E coater ${sfx}`);
  await page.getByRole('combobox', { name: /^Kind/ }).selectOption('Vendor');
  await expect(page.getByRole('combobox', { name: /Site project/ })).toHaveCount(0);
  await pickComboboxOption(page, page, /Vendor company/, exactly(company.data!.name));
  await expectJobEvents(page, 'ADM-4', ['user_job_started']);
  await page.getByRole('button', { name: 'Create warehouse' }).click();
  await expect(page.getByText(`E2E-VND${sfx}`)).toBeVisible({ timeout: 20_000 });
  await expectJobEvents(page, 'ADM-4', ['user_job_started', 'user_job_done']);
  const vendor = { code: `E2E-VND${sfx}`, name: `E2E coater ${sfx}` };

  await postTransfer(page, warehouse, vendor, item.code, '20');
  await page.goto('/stock');
  await filterWarehouse(page, vendor);
  const row = page.getByRole('row', { name: new RegExp(item.code) });
  await expect(await onHandCell(page, item.code)).toHaveText(/^20\s+\S+$/, { timeout: 20_000 });
  await expect(row).toContainText(`At ${company.data!.name}`);

  await postTransfer(page, vendor, warehouse, item.code, '20');
  await expectOnHand(page, warehouse, item.code, '20');
  await page.goto('/stock');
  await filterWarehouse(page, vendor);
  await expect(page.getByRole('row', { name: new RegExp(item.code) })).toHaveCount(0);
});
