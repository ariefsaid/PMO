// @e2e-isolation: self-isolated — owns its client, tax project and one draft invoice; deletes them in afterEach. Reads the seeded Finance and Admin logins only.
/**
 * JOB-E13 finance lane (AR-2, AR-3): Finance approves an invoice another person drafted, then records its tax invoice
 * number. Each job sends one start when its form opens and one done after its save, and no event carries the amount,
 * the tax number, the client or a person.
 */
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { userClient } from './support/stockFixture';

test.setTimeout(150_000);

const RATE = 7_345_000;
const TAX_NUMBER = '010.000-26.73450012';
const db = serviceClient('JOB-E13 finance');
let run = '';
let companyId = '';
let projectId = '';
let invoiceId = '';

test.beforeEach(async () => {
  run = runId('e13ar');
  companyId = need('client', await db.from('companies').insert({ org_id: ORG_ID, name: `${run} client`, type: 'Client' }).select('id').single()).id;
  projectId = need('project', await db.from('projects').insert({
    org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'IDR', client_id: companyId, contract_value: 100_000_000,
    tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 12, tax_base_numerator: 11, tax_base_denominator: 12,
  }).select('id').single()).id;
  // Another person drafts it, by the app's own function: Finance cannot approve an invoice it wrote.
  const author = await userClient('admin@acme.test');
  invoiceId = need('draft invoice', await author.rpc('create_native_sales_invoice', {
    p_project_id: projectId, p_customer_id: companyId, p_lines: [{ item_code: 'SVC-E13', qty: 1, rate: RATE, description: 'Site survey' }],
  }));
});

test.afterEach(async () => {
  if (projectId) {
    ok('invoice cleanup', await db.from('sales_invoices').delete().eq('project_id', projectId));
    ok('project cleanup', await db.from('projects').delete().eq('id', projectId));
  }
  if (companyId) ok('client cleanup', await db.from('companies').delete().eq('id', companyId));
  projectId = ''; companyId = ''; invoiceId = '';
});

async function expectNoPrivateFact(page: Page) {
  const sent = await page.evaluate(() => JSON.stringify((window as unknown as { __pmoAnalyticsTap: unknown[] }).__pmoAnalyticsTap));
  expect(sent).toContain('user_job_done');
  for (const fact of [run, String(RATE), '8152950', TAX_NUMBER, TAX_NUMBER.replace(/\D/g, ''), 'Priya', 'finance@']) expect(sent).not.toContain(fact);
}

test('JOB-E13 AR-2 AR-3 Finance approves another person\'s invoice, then records its tax invoice number', async ({ page }) => {
  await installJobTap(page);
  await signIn(page, 'finance@acme.test');
  await page.goto(`/sales-invoices/${invoiceId}`);
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  const confirm = page.getByRole('dialog', { name: `Approve the invoice for ${run} client?` });
  await expect(confirm).toBeVisible();
  await expectJobEvents(page, 'AR-2', ['user_job_started']);
  await confirm.getByRole('button', { name: 'Approve invoice' }).click();
  await expect(confirm).toBeHidden({ timeout: 15_000 });
  await expectJobEvents(page, 'AR-2', ['user_job_started', 'user_job_done']);
  const approved = need('approved invoice', await db.from('sales_invoices').select('status, si_number').eq('id', invoiceId).single());
  expect(approved.status).toBe('Unpaid');
  await expectNoPrivateFact(page);

  // The tax office's number arrives after the approval: Finance finds the invoice in the list and records it.
  await page.goto('/sales-invoices');
  await page.getByLabel('Search sales invoices').fill(`${run} client`);
  await expect(page.getByText(/^Showing 1 of \d+$/)).toBeVisible({ timeout: 15_000 });
  const row = page.getByRole('row').filter({ hasText: `${run} client` });
  await row.getByRole('button', { name: 'Row actions' }).click();
  await page.getByRole('menuitem', { name: 'Record e-Faktur' }).click();
  const form = page.getByRole('dialog', { name: 'Record e-Faktur details' });
  await form.getByLabel('e-Faktur number').fill(TAX_NUMBER);
  await form.getByLabel('e-Faktur date').fill(orgToday());
  await expectJobEvents(page, 'AR-3', ['user_job_started']);
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form).toBeHidden({ timeout: 15_000 });
  await expectJobEvents(page, 'AR-3', ['user_job_started', 'user_job_done']);
  const recorded = need('recorded invoice', await db.from('sales_invoices').select('efaktur_number, efaktur_date').eq('id', invoiceId).single());
  expect(recorded).toEqual({ efaktur_number: TAX_NUMBER, efaktur_date: orgToday() });
  await expectNoPrivateFact(page);
});
