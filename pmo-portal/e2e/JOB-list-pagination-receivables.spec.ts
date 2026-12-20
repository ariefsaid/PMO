// @e2e-isolation: self-isolated — owns its organisation, finance officer and 51 invoices.
import { expect, test } from '@playwright/test';
import { need, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);
test.use({ viewport: { width: 1440, height: 900 } });

test('a finance officer filters, pages and opens an invoice', async ({ page }) => {
  const db = serviceClient('receivables-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Receivables pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true, default_currency: 'USD' }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    officer = await createJobRoleUser(db, org.id, 'finance_officer');
    const invoices = need('invoices', await db.from('sales_invoices').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, si_number: `SI-JOURNEY-${String(i).padStart(2, '0')}`, invoice_date: '2026-01-01',
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 50 - i)).toISOString(),
      amount: 100, tax_amount: 0, tax_treatment: 'exclusive', currency: 'USD', status: 'Unpaid', erp_outstanding_amount: 100,
    }))).select('id,si_number'));
    const first = invoices.find((invoice) => invoice.si_number === 'SI-JOURNEY-00');
    if (!first) throw new Error('The first fixture invoice was not returned');
    await officer.signIn(page);
    await page.goto('/finance/receivables?group=none');
    await page.getByRole('searchbox', { name: 'Search sales invoices' }).fill('SI-JOURNEY');
    await expect(page.getByRole('button', { name: 'Open SI-JOURNEY-00' })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('button', { name: 'Open SI-JOURNEY-50' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('button', { name: 'Open SI-JOURNEY-00' }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]open=${first.id}(?:&|$)`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (officer) await officer.remove(); }
  }
});

test('a finance officer filters, pages and opens a received-payment record', async ({ page }) => {
  const db = serviceClient('payments-list-pagination');
  const org = need('organisation', await db.from('organizations').insert({ name: `Payment pagination ${crypto.randomUUID()}`, built_in_roles_enabled: true, default_currency: 'USD' }).select('id').single());
  let officer: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    officer = await createJobRoleUser(db, org.id, 'finance_officer');
    const payments = need('payments', await db.from('incoming_payments').insert(Array.from({ length: 51 }, (_, i) => ({
      org_id: org.id, ip_number: `IP-JOURNEY-${String(i).padStart(2, '0')}`, date: '2026-01-01', status: 'Scheduled', currency: 'USD', pmo_native: false,
      created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, 50 - i)).toISOString(),
    }))).select('id,ip_number'));
    const first = payments.find((payment) => payment.ip_number === 'IP-JOURNEY-00');
    if (!first) throw new Error('The first fixture payment was not returned');
    await officer.signIn(page);
    await page.goto('/finance/receivables?view=payments');
    await page.getByRole('searchbox', { name: 'Search incoming payments' }).fill('IP-JOURNEY');
    await expect(page.getByRole('button', { name: 'Open IP-JOURNEY-00' })).toBeVisible();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page.getByRole('button', { name: 'Open IP-JOURNEY-50' })).toBeVisible();
    await page.getByRole('button', { name: 'Previous page' }).click();
    await page.getByRole('button', { name: 'Open IP-JOURNEY-00' }).click();
    await expect(page).toHaveURL(new RegExp(`[?&]open=${first.id}(?:&|$)`));
  } finally {
    try { removeJobOrganization(org.id); } finally { if (officer) await officer.remove(); }
  }
});
