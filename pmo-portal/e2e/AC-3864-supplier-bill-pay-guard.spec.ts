// @e2e-isolation: self-isolated — owns its organisation (match on), Finance login, purchase, lines, bill and payment; removes them in finally.
import { test, expect } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3864 — Finance opens a purchase whose bill has no lines: the pay button is off with the reason. Finance fills the
 * bill lines against the ordered and received lines, the button turns on, and recording the payment marks the purchase paid.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(240_000);

test('AC-3864 a bill without lines turns the pay button off until its lines are filled, then Finance pays it', async ({ page }) => {
  const db = serviceClient('#3864 supplier bill');
  const orgId = crypto.randomUUID();
  const tag = runId('s3864');
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'IDR' }));
    const finance = await createJobRoleUser(db, orgId, 'finance_manager');
    ok('match on', await db.from('org_three_way_match_settings').insert({ org_id: orgId, enabled: true, enabled_at: new Date().toISOString(), updated_by: finance.id }));
    const vendor = need('vendor', await db.from('companies').insert({ org_id: orgId, name: `${tag} Supplier`, type: 'Vendor' }).select('id').single());
    const purchase = need('purchase', await db.from('procurements').insert({
      org_id: orgId, title: `${tag} cement`, status: 'Vendor Invoiced', currency: 'IDR', total_value: 1_000_000, vendor_id: vendor.id, requested_by_id: finance.id,
    }).select('id').single());
    const item = need('ordered line', await db.from('procurement_items').insert({
      org_id: orgId, procurement_id: purchase.id, name: `${tag} cement bags`, quantity: 10, rate: 100_000,
    }).select('id').single());
    const receipt = need('receipt', await db.from('procurement_receipts').insert({
      org_id: orgId, procurement_id: purchase.id, gr_number: `GR-${tag}`, receipt_date: '2026-12-27', status: 'Complete',
    }).select('id').single());
    ok('received line', await db.from('procurement_receipt_lines').insert({ org_id: orgId, receipt_id: receipt.id, item_id: item.id, quantity: 10, recorded_by: finance.id }));
    ok('bill', await db.from('procurement_invoices').insert({
      org_id: orgId, procurement_id: purchase.id, vi_number: `VI-${tag}`, amount: 1_000_000, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 110_000, invoice_date: '2026-12-28', status: 'Received',
    }));

    await finance.signIn(page);
    await page.goto(`/procurement/${purchase.id}`);
    const pay = page.getByRole('button', { name: 'Record payment', exact: true });
    await expect(pay).toBeDisabled();
    await expect(page.getByTestId('pay-block-note')).toContainText(`The lines of bill VI-${tag} are not filled`);
    await page.getByRole('button', { name: 'Fill bill lines' }).click();
    const lines = page.getByRole('dialog');
    await expect(lines).toBeVisible();
    const line = lines.getByTestId(`match-line-${item.id}`);
    await line.getByLabel('Quantity').fill('10');
    await expect(line.getByLabel('Rate')).toHaveValue('100,000');
    await lines.getByRole('button', { name: 'Save lines' }).click();
    await expect(lines.getByTestId('match-lines-result')).toHaveText('Lines saved. This bill now matches, so its hold is released.');
    await lines.getByRole('button', { name: 'Done' }).click();
    await expect(lines).toBeHidden();

    await expect(page.getByTestId('pay-block-note')).toHaveCount(0);
    await expect(pay).toBeEnabled();
    await pay.click();
    const confirm = page.getByRole('alertdialog').or(page.getByRole('dialog'));
    await expect(confirm).toContainText('1,110,000');
    await confirm.getByRole('button', { name: 'Mark as Paid' }).click();
    await expect(confirm).toBeHidden();

    await expect(pay).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 }).locator('..').getByText('Paid', { exact: true })).toBeVisible();
    await expect.poll(async () => need('purchase status', await db.from('procurements').select('status').eq('id', purchase.id).single()).status).toBe('Paid');
    const payments = need('payments', await db.from('payments').select('status, amount').eq('procurement_id', purchase.id));
    expect(payments).toEqual([{ status: 'Paid', amount: 1_110_000 }]);
  } finally {
    removeJobOrganization(orgId);
  }
});
