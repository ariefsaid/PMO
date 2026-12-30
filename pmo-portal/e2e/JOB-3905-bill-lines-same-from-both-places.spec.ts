// @e2e-isolation: self-isolated — owns its organisation (match on), Finance login, purchase, lines and bill; removes them in finally.
import { test, expect, type Page } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3905 — Finance opens a purchase whose bill has no lines. The bill lines window starts with the quantities of the order
 * from the payment notice and from the bill in the documents section. Closing it records nothing; Save lines does.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(240_000);

test('JOB-3905 Finance finds the ordered quantities in the bill lines window from both places, and only Save lines records them', async ({ page }) => {
  const db = serviceClient('#3905 bill lines');
  const orgId = crypto.randomUUID();
  const tag = runId('s3905');
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'IDR' }));
    const finance = await createJobRoleUser(db, orgId, 'finance_manager');
    ok('match on', await db.from('org_three_way_match_settings').insert({ org_id: orgId, enabled: true, enabled_at: new Date().toISOString(), updated_by: finance.id }));
    const vendor = need('vendor', await db.from('companies').insert({ org_id: orgId, name: `${tag} Supplier`, type: 'Vendor' }).select('id').single());
    const purchase = need('purchase', await db.from('procurements').insert({
      org_id: orgId, title: `${tag} cement and sand`, status: 'Vendor Invoiced', currency: 'IDR', total_value: 1_500_000, vendor_id: vendor.id, requested_by_id: finance.id,
    }).select('id').single());
    const addItem = async (name: string, quantity: number, rate: number) => need(name, await db.from('procurement_items').insert({
      org_id: orgId, procurement_id: purchase.id, name: `${tag} ${name}`, quantity, rate,
    }).select('id').single()).id as string;
    const cement = await addItem('cement bags', 10, 100_000);
    const sand = await addItem('sand', 2.5, 200_000);
    const receipt = need('receipt', await db.from('procurement_receipts').insert({
      org_id: orgId, procurement_id: purchase.id, gr_number: `GR-${tag}`, receipt_date: '2026-12-27', status: 'Complete',
    }).select('id').single());
    ok('received lines', await db.from('procurement_receipt_lines').insert([
      { org_id: orgId, receipt_id: receipt.id, item_id: cement, quantity: 10, recorded_by: finance.id },
      { org_id: orgId, receipt_id: receipt.id, item_id: sand, quantity: 2.5, recorded_by: finance.id },
    ]));
    const bill = need('bill', await db.from('procurement_invoices').insert({
      org_id: orgId, procurement_id: purchase.id, vi_number: `VI-${tag}`, amount: 1_500_000, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 165_000, invoice_date: '2026-12-28', status: 'Received',
    }).select('id').single());
    const recorded = async () => need('recorded lines', await db.from('procurement_bill_match_lines').select('item_id, quantity').eq('invoice_id', bill.id).order('quantity'));

    const expectOrderedQuantities = async (p: Page) => {
      const lines = p.getByRole('dialog', { name: `Bill lines · VI-${tag}` });
      await expect(lines.getByTestId(`match-line-${cement}`).getByLabel('Quantity')).toHaveValue('10');
      await expect(lines.getByTestId(`match-line-${sand}`).getByLabel('Quantity')).toHaveValue('2.5');
      await expect(lines.getByTestId('match-lines-prefilled')).toContainText('Quantities are filled from the order.');
      return lines;
    };

    await finance.signIn(page);
    await page.goto(`/procurement/${purchase.id}`);
    const pay = page.getByRole('button', { name: 'Record payment', exact: true });
    await expect(pay).toBeDisabled();
    await page.getByRole('button', { name: 'Fill bill lines' }).click();
    const fromNotice = await expectOrderedQuantities(page);
    await fromNotice.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(fromNotice).toBeHidden();
    expect(await recorded()).toEqual([]);

    await page.goto(`/procurement/${purchase.id}/files`);
    await page.getByTestId(`bill-match-held-${bill.id}`).getByRole('button', { name: 'Edit bill lines' }).click();
    const fromDocuments = await expectOrderedQuantities(page);
    await fromDocuments.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(fromDocuments).toBeHidden();
    expect(await recorded()).toEqual([]);

    await page.goto(`/procurement/${purchase.id}`);
    await page.getByRole('button', { name: 'Fill bill lines' }).click();
    const lines = await expectOrderedQuantities(page);
    await lines.getByRole('button', { name: 'Save lines' }).click();
    await expect(lines.getByTestId('match-lines-result')).toHaveText('Lines saved. This bill now matches, so its hold is released.');
    await lines.getByRole('button', { name: 'Done' }).click();
    await expect(pay).toBeEnabled();
    expect(await recorded()).toEqual([{ item_id: sand, quantity: 2.5 }, { item_id: cement, quantity: 10 }]);
  } finally {
    removeJobOrganization(orgId);
  }
});
