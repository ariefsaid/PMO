// @e2e-isolation: self-isolated — owns its organisation, Finance login, client and invoice; removes them in finally.
import { test, expect } from '@playwright/test';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { need, ok, runId, serviceClient } from './support/jobFixtures';

/**
 * #3864 — Finance records a client payment: the button is off until an amount is set, choosing an invoice fills the
 * amounts, clearing the amount turns it off again with its reason, and a bank reference shows in the payments list.
 * NOT RUN when written (no browser test in the build). The test box runs it.
 */
test.use({ serviceWorkers: 'block' });
test.setTimeout(180_000);

test('AC-3864 a Finance login records a client payment with a bank reference', async ({ page }) => {
  const db = serviceClient('#3864 client payment');
  const orgId = crypto.randomUUID();
  const tag = runId('c3864');
  const reference = `TRF-${tag}`;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: tag, built_in_roles_enabled: true, default_currency: 'IDR' }));
    const finance = await createJobRoleUser(db, orgId, 'finance_manager');
    const client = need('client', await db.from('companies').insert({ org_id: orgId, name: `${tag} Client`, type: 'Client' }).select('id').single());
    ok('invoice', await db.from('sales_invoices').insert({
      org_id: orgId, customer_id: client.id, invoice_date: '2026-07-01', amount: 500_000, tax_amount: 0, tax_treatment: 'inclusive',
      currency: 'IDR', status: 'Unpaid', pmo_native: true, native_lines: [{ d: tag }], erp_outstanding_amount: 500_000, si_number: `SI-${tag}`,
    }));

    await finance.signIn(page);
    await page.goto('/finance/incoming-payments');
    await page.getByRole('button', { name: /Receive payment/i }).first().click();

    const submit = page.getByRole('button', { name: 'Record payment' });
    await page.getByRole('combobox', { name: 'Customer' }).click();
    await page.getByRole('option', { name: new RegExp(`${tag} Client`) }).click();
    await expect(submit).toBeDisabled();
    await expect(page.getByText('Enter an amount settled above 0.').first()).toBeVisible();

    await page.getByRole('combobox', { name: /Sales Invoice/ }).click();
    await page.getByRole('option', { name: new RegExp(`SI-${tag}`) }).click();
    await expect(page.getByLabel(/Amount settled/)).toHaveValue('500,000');
    await expect(submit).toBeEnabled();

    await page.getByLabel(/Amount settled/).fill('');
    await expect(submit).toBeDisabled();
    await expect(page.getByText('Enter an amount settled above 0.').first()).toBeVisible();

    await page.getByLabel(/Amount settled/).fill('500000');
    await page.getByLabel(/Bank reference/).fill(reference);
    await submit.click();
    await expect(page.getByText(reference).first()).toBeVisible({ timeout: 30_000 });
  } finally {
    removeJobOrganization(orgId);
  }
});
