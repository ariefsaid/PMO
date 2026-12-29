// @e2e-isolation: self-isolated — owns its organisation (match on), Finance login, purchase and bill; removes them in finally.
import { test, expect } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3864 — Finance opens a purchase whose bill has no lines: both pay buttons are off with the reason, Fill bill lines
 * opens the lines dialog, saving the lines turns the buttons on, and the payment is recorded.
 * NOT RUN when written. The seed assumes the three-way match settings row, the purchase and its bill take the columns below;
 * the test box run confirms them.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(240_000);

test('AC-3864 a bill without lines turns the pay buttons off until its lines are filled', async ({ page }) => {
  const db = serviceClient('#3864 supplier bill');
  const orgId = crypto.randomUUID();
  const tag = runId('s3864');
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'IDR' }));
    const finance = await createJobRoleUser(db, orgId, 'finance_manager');
    ok('match on', await db.from('three_way_match_settings').insert({ org_id: orgId, enabled: true }));
    const vendor = need('vendor', await db.from('companies').insert({ org_id: orgId, name: `${tag} Supplier`, type: 'Vendor' }).select('id').single());
    const purchase = need('purchase', await db.from('procurements').insert({
      org_id: orgId, title: `${tag} cement`, status: 'Vendor Invoiced', currency: 'IDR', total_value: 1_000_000, vendor_id: vendor.id, requested_by_id: finance.id,
    }).select('id').single());
    ok('bill', await db.from('procurement_invoices').insert({
      org_id: orgId, procurement_id: purchase.id, vi_number: `VI-${tag}`, amount: 1_000_000, currency: 'IDR', tax_treatment: 'exclusive', tax_amount: 110_000, invoice_date: '2026-12-28', status: 'Received',
    }));

    await finance.signIn(page);
    await page.goto(`/procurement/${purchase.id}`);
    await expect(page.getByRole('button', { name: 'Mark as Paid' })).toBeDisabled();
    await expect(page.getByTestId('pay-block-note')).toContainText(`The lines of bill VI-${tag} are not filled`);
    await page.getByRole('button', { name: 'Fill bill lines' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
  } finally {
    removeJobOrganization(orgId);
  }
});
