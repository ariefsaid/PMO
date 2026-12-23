// @e2e-isolation: self-isolated — creates its own storekeeper login, central warehouse and item per run and deletes the count draft it makes; the append-only ledger is untouched (a draft count posts nothing).
/**
 * JOB-3140 — a storekeeper prepares a count the client co-signs: types the client's form number and attaches the signed copy
 * on the sheet itself, saves, and both are on the saved count (#3140). Goal oracle: the number and the file on the count page.
 */
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { pickComboboxOption, exactly } from './helpers';
import { roleJobUser } from './support/roleJobUser';
import { keeperOf, makeItem, makeWarehouse, runSuffix, userClient } from './support/stockFixture';

test.setTimeout(180_000);

test('JOB-3140 storekeeper records the client form number and attaches the signed copy while preparing the count', async ({ page }) => {
  const svc = serviceClient('JOB-3140');
  const admin = await userClient('admin@acme.test');
  const sfx = runSuffix();
  const storekeeper = await roleJobUser(svc, 'storekeeper', runId('3140-sk'));
  let countDocId = '';
  try {
    const item = await makeItem(admin, sfx, '3140');
    const wh = await makeWarehouse(admin, sfx, '3140', 'central');
    await keeperOf(admin, wh.id, storekeeper.id);
    await storekeeper.signIn(page);
    await page.goto('/stock/new/count');
    await pickComboboxOption(page, page, /^Warehouse/, exactly(wh.name));
    await page.getByRole('combobox', { name: /^Item/ }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(item.code);
    await page.getByRole('listbox').getByRole('option', { name: new RegExp(item.code) }).click();
    await page.getByLabel(/^Counted/).fill('3');
    // #3362: the line is one row of the sheet grid: system figure, counted box, difference and the cost column in the same row
    const row = page.getByTestId('count-line-1');
    await expect(row.getByTestId('system-1')).toContainText('0');
    await expect(row.getByTestId('variance-1')).toContainText('+3');
    await expect(page.getByTestId('count-sheet')).toContainText('1 differs from the book');
    await expect(row.getByLabel(/^Unit cost/)).toBeVisible();
    await page.getByLabel(/^Reason/).fill('Joint count found stock not in the system');
    await page.getByLabel(/^Unit cost/).fill('10');
    await page.getByLabel(/^Client form number/).fill(`JC-${sfx}`);
    await page.getByLabel(/^Signed copy/).setInputFiles({ name: 'joint-count.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 joint count') });
    await page.getByRole('button', { name: 'Save draft' }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    countDocId = page.url().split('/').pop() ?? '';
    await expect(page.getByText(`JC-${sfx}`)).toBeVisible();
    await page.getByRole('button', { name: 'Attachments', exact: true }).click();
    await expect(page.getByRole('button', { name: 'joint-count.pdf' })).toBeVisible({ timeout: 20_000 });
  } finally {
    if (countDocId) await svc.from('stock_document_files').delete().eq('document_id', countDocId);
    if (countDocId) await svc.from('stock_documents').delete().eq('id', countDocId).eq('status', 'Draft');
    await storekeeper.cleanup();
  }
});
