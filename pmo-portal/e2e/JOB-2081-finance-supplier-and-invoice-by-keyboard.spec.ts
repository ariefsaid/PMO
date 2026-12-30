// @e2e-isolation: self-isolated — its own supplier and two purchases under unique names; removes only its own rows.
// JOB-2081 (Finance names a supplier and records a supplier invoice by keyboard). Goal: Finance finishes both inline rows of the purchase
// page with Enter, leaves them with Esc, and is taken to a wrong amount. The oracles are the saved supplier, the one saved bill and the focus.
// Run: E2E_SERVER=build scripts/e2e-local.sh e2e/JOB-2081-finance-supplier-and-invoice-by-keyboard.spec.ts
import { test, expect } from '@playwright/test';
import { login } from './helpers';
import { createProcurementFixture, serviceClient, type ProcurementFixture } from './procurement-fixture';
import { ORG_ID, need, orgToday } from './support/jobJourney';

test.setTimeout(120_000);

test('JOB-2081 Finance names the supplier, then records the supplier invoice, with Enter and Esc', async ({ page }) => {
  const db = serviceClient();
  const must = need('JOB-2081');
  const run = `Rowkeys ${crypto.randomUUID().slice(0, 8)}`;
  const vendor = crypto.randomUUID();
  const made: ProcurementFixture[] = [];
  try {
    must('supplier', await db.from('companies').insert({ id: vendor, org_id: ORG_ID, name: `${run} supplier`, type: 'Vendor' }).select('id').single());
    const unnamed = await createProcurementFixture({ status: 'Ordered', title: `${run} no supplier` });
    made.push(unnamed);
    must('bill', await db.from('procurement_invoices').insert({
      org_id: ORG_ID, procurement_id: unnamed.id, vi_number: `VI-${run}`, invoice_date: orgToday(), status: 'Paid', amount: 100000,
      currency: 'IDR', tax_treatment: 'inclusive', tax_amount: 0, withheld_amount: 20000, withheld_pph_type: 'pph23',
    }).select('id').single());
    const received = await createProcurementFixture({ status: 'Received', title: `${run} to bill`, withSupplier: true });
    made.push(received);

    await login(page, 'finance@acme.test');

    await test.step('Set supplier: Save says why it is off, Esc leaves, Enter on the chosen supplier saves', async () => {
      await page.goto(`${unnamed.url}/files`);
      const opener = page.getByRole('button', { name: 'Set supplier' }).first();
      const dialog = page.getByRole('dialog', { name: 'Set supplier' });
      const picker = dialog.getByRole('combobox', { name: 'Supplier' });
      await opener.press('Enter', { timeout: 20_000 });
      // The suppliers load on the first open; the picker is off until then.
      await expect(picker).toBeEnabled({ timeout: 20_000 });
      await picker.focus();
      await expect(dialog.getByRole('button', { name: 'Save supplier' })).toHaveAccessibleDescription('Choose a supplier first');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(opener).toBeFocused();

      await page.keyboard.press('Enter');
      await expect(picker).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.type(`${run} supplier`);
      await expect(page.getByRole('option', { name: `${run} supplier` })).toBeVisible();
      await page.keyboard.press('Enter');
      // Enter in the open list chose the supplier and saved nothing.
      await expect(picker).toContainText(`${run} supplier`);
      await expect(picker).toBeFocused();
      expect(must('unsaved supplier', await db.from('procurements').select('id, vendor_id').eq('id', unnamed.id).single()).vendor_id).toBeNull();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      expect(must('saved supplier', await db.from('procurements').select('id, vendor_id').eq('id', unnamed.id).single()).vendor_id).toBe(vendor);
    });

    await test.step('Supplier invoice: Esc leaves, a wrong amount gets the focus, Enter twice records one bill', async () => {
      await page.goto(received.url);
      const opener = page.getByRole('button', { name: 'Record supplier invoice' });
      const row = page.getByTestId('vi-inline-capture');
      const amount = page.getByTestId('vi-amount-input');
      const save = page.getByTestId('btn-submit-vi-capture');
      await opener.press('Enter', { timeout: 20_000 });
      await amount.focus();
      await page.keyboard.press('Escape');
      await expect(row).toBeHidden();
      await expect(opener).toBeFocused();

      await page.keyboard.press('Enter');
      await page.getByTestId('vi-tax-treatment-select').selectOption('exclusive');
      await page.getByTestId('vi-tax-amount-input').fill('0');
      await page.getByTestId('vi-date-input').fill('');
      await expect(save).toBeDisabled();
      await expect(save).toHaveAccessibleDescription('Enter the invoice date first');
      await page.getByTestId('vi-date-input').fill(orgToday());

      // Enter in an open list belongs to the list.
      await page.getByTestId('vi-status-select').focus();
      await page.keyboard.press('Space');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await expect(page.getByTestId('vi-status-select')).toHaveValue('Scheduled');
      await expect(row).toBeVisible();

      await amount.fill('1.2.3');
      await page.getByTestId('vi-ref-input').fill(`${run} INV`);
      await page.getByTestId('vi-ref-input').press('Enter');
      await expect(amount).toBeFocused();
      await expect(amount).toHaveAttribute('aria-invalid', 'true');
      const bills = async () => must('bills', await db.from('procurement_invoices').select('amount, status, reference_number').eq('procurement_id', received.id));
      expect(await bills()).toEqual([]);

      await amount.fill('12000');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Enter');
      await expect(row).toBeHidden({ timeout: 20_000 });
      await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Vendor Invoiced', { timeout: 20_000 });
      expect(await bills()).toEqual([{ amount: 12000, status: 'Scheduled', reference_number: `${run} INV` }]);
    });
  } finally {
    for (const purchase of made) {
      await db.from('procurement_invoices').delete().eq('procurement_id', purchase.id);
      await purchase.cleanup();
    }
    await db.from('companies').delete().eq('id', vendor);
  }
});
