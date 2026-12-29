// @e2e-isolation: self-isolated — owns its organisation, Finance login, purchase, bill and part payment; removes them in finally.
import { test, expect } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3864 — Finance opens a purchase with a bill and a part payment: Unpaid reads "with tax" and shows the sum behind it.
 * NOT RUN when written. The column names below are the ones the purchase page reads; the test box run confirms them.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

test('AC-3864 Unpaid is the amount with tax after a part payment', async ({ page }) => {
  const db = serviceClient('#3864 unpaid with tax');
  const orgId = crypto.randomUUID();
  const tag = runId('u3864');
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'IDR' }));
    const finance = await createJobRoleUser(db, orgId, 'finance_manager');
    const vendor = need('vendor', await db.from('companies').insert({ org_id: orgId, name: `${tag} Supplier`, type: 'Vendor' }).select('id').single());
    const purchase = need('purchase', await db.from('procurements').insert({
      org_id: orgId, title: `${tag} cement`, status: 'Vendor Invoiced', currency: 'IDR', total_value: 2_100_000, vendor_id: vendor.id, requested_by_id: finance.id,
    }).select('id').single());
    const bill = need('bill', await db.from('procurement_invoices').insert({
      org_id: orgId, procurement_id: purchase.id, vi_number: `VI-${tag}`, amount: 2_100_000, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 231_000, invoice_date: '2026-12-28', status: 'Received',
    }).select('id').single());
    ok('payment', await db.from('payments').insert({
      org_id: orgId, procurement_id: purchase.id, invoice_id: bill.id, amount: 1_000_000, status: 'Paid', payment_date: '2026-12-29',
    }));

    await finance.signIn(page);
    await page.goto(`/procurement/${purchase.id}`);
    const money = page.getByTestId('procurement-money-summary');
    await expect(money.getByText('Unpaid (with tax)')).toBeVisible();
    await expect(money.getByTestId('money-unpaid-sum')).toContainText(/2,100,000.*231,000.*1,000,000/);
  } finally {
    removeJobOrganization(orgId);
  }
});
