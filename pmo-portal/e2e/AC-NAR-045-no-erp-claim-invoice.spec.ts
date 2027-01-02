// @e2e-isolation: self-isolated — creates its own uniquely-named client, VAT project, contract lines and evidence document each run, bills, approves and settles its own claim, and deletes all of it afterwards; touches no shared seed row.
/**
 * AC-NAR-045 — #2465, the one cross-stack journey for billing a progress claim without an ERP. Finance makes a claim from the
 * project's contract lines, attaches its evidence and creates its invoice in PMO; the invoice is a Draft that the claim's
 * author cannot approve; an Admin reads it on the Approvals queue and approves it (the second person); Finance records the
 * payment. JOB-E13: the claim's invoice sends AR-1 and CF-FIN-3, the approval from the queue sends AR-2. Goal oracle: the project's billed work moves once (when the invoice is approved), and paying it does not move it again.
 */
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { loadEnv } from 'vite';
import { signIn, requireServiceRoleKey, pickComboboxOption } from './helpers';
import { expectDoneOnlyAfterSave, installJobTap } from './support/jobAnalytics';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

const ORG_ID = process.env.E2E_ORG_ID ?? '00000000-0000-0000-0000-000000000001';
const VITE_ENV = loadEnv('development', process.cwd(), 'VITE_');
const SUPABASE_URL = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_URL ?? VITE_ENV.VITE_SUPABASE_URL,
);

test.setTimeout(180_000);

let admin: SupabaseClient | undefined;
let projectId = '';
let companyId = '';
let documentId = '';
let tag = '';
const localized = (en: string, id: string) => new RegExp(`(?:${en}|${id})`, 'i');
const localizedExact = (en: string, id: string) => new RegExp(`^(?:${en}|${id})$`, 'i');

test.beforeEach(async () => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('AC-NAR-045 needs SUPABASE_SERVICE_ROLE_KEY — run it via scripts/e2e-local.sh, which exports it');
  admin = createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
  tag = `NAR-045 ${Date.now()}`;
  const company = await admin.from('companies').insert({ org_id: ORG_ID, name: `${tag} Client`, type: 'Client' }).select('id').single();
  if (company.error) throw new Error(`AC-NAR-045 fixture company: ${company.error.message}`);
  companyId = company.data.id;
  const project = await admin.from('projects').insert({
    org_id: ORG_ID, name: tag, status: 'Ongoing Project', currency: 'IDR', client_id: companyId,
    contract_value: 10_000_000, tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 12,
    tax_base_numerator: 11, tax_base_denominator: 12,
  }).select('id').single();
  if (project.error) throw new Error(`AC-NAR-045 fixture project: ${project.error.message}`);
  projectId = project.data.id;
  const line = await admin.from('boq_items').insert({
    org_id: ORG_ID, project_id: projectId, item_code: 'SURVEY', description: 'Route survey', unit: 'km', quantity: 10, rate: 50_000,
  });
  if (line.error) throw new Error(`AC-NAR-045 fixture contract line: ${line.error.message}`);
  documentId = randomUUID();
  const evidence = await admin.from('project_documents').insert({
    id: documentId, org_id: ORG_ID, project_id: projectId, category: 'Report', title: `${tag} progress report`, revision: 'A',
    status: 'Approved', file_path: `${ORG_ID}/${projectId}/${documentId}/report.pdf`,
  });
  if (evidence.error) throw new Error(`AC-NAR-045 fixture evidence: ${evidence.error.message}`);
});

test.afterEach(async () => {
  if (!admin) return;
  const fail = (step: string, e: { message: string } | null) => { if (e) throw new Error(`AC-NAR-045 cleanup ${step}: ${e.message}`); };
  if (projectId) {
    const invoices = await admin.from('sales_invoices').select('id').eq('project_id', projectId);
    fail('invoice read', invoices.error);
    const ids = (invoices.data ?? []).map((r: { id: string }) => r.id);
    if (ids.length > 0) {
      const receipts = await admin.from('incoming_payments').select('id').in('sales_invoice_id', ids);
      fail('receipt read', receipts.error);
      const receiptIds = (receipts.data ?? []).map((r: { id: string }) => r.id);
      if (receiptIds.length > 0) fail('allocations', (await admin.from('incoming_payment_allocations').delete().in('incoming_payment_id', receiptIds)).error);
      fail('receipts', (await admin.from('incoming_payments').delete().in('sales_invoice_id', ids)).error);
    }
    fail('invoices', (await admin.from('sales_invoices').delete().eq('project_id', projectId)).error);
    const claims = await admin.from('progress_claims').select('id').eq('project_id', projectId);
    fail('claim read', claims.error);
    const claimIds = (claims.data ?? []).map((r: { id: string }) => r.id);
    if (claimIds.length > 0) {
      fail('evidence', (await admin.from('progress_claim_evidence').delete().in('claim_id', claimIds)).error);
      fail('claims', (await admin.from('progress_claims').delete().in('id', claimIds)).error);
    }
    fail('documents', (await admin.from('project_documents').delete().eq('project_id', projectId)).error);
    fail('contract lines', (await admin.from('boq_items').delete().eq('project_id', projectId)).error);
    fail('project', (await admin.from('projects').delete().eq('id', projectId)).error);
    projectId = '';
  }
  if (companyId) {
    fail('company', (await admin.from('companies').delete().eq('id', companyId)).error);
    companyId = '';
  }
});

/** The project's "Billed to date" figure in the Contract tab's claims card (a bare number, as the card prints it). */
async function billedWork(page: Page): Promise<string> {
  await page.goto(`/projects/${projectId}/contract`);
  const details = page.getByText(localizedExact('Billing summary details', 'Rincian ringkasan penagihan'));
  await expect(details).toBeVisible({ timeout: 15_000 });
  await details.click();
  const figure = page.getByTestId('work-orders-billing-detail').locator('div')
    .filter({ has: page.getByText(localizedExact('Billed to date', 'Ditagih s.d. saat ini')) }).locator('dd').first();
  await expect(figure).toBeVisible({ timeout: 15_000 });
  return (await figure.innerText()).replace(/\D/g, '');
}

test('AC-NAR-045 a no-ERP org bills a progress claim: claim, evidence, PMO invoice, a second person approves, payment received, billed work moves once', async ({ page }) => {
  // Finance makes the claim from the contract lines: 4 km of 10 → 200,000 excl. PPN.
  await installJobTap(page);
  await signIn(page, 'finance@acme.test');
  expect(await billedWork(page)).toBe('0');
  await page.getByRole('button', { name: localized('New claim', 'Tagihan baru') }).click();
  const claimForm = page.getByRole('dialog');
  await claimForm.getByLabel(/SURVEY/).fill('4');
  await claimForm.getByRole('button', { name: localized('Create claim', 'Buat tagihan') }).click();

  // The next step is the evidence.
  const evidenceForm = page.getByRole('dialog');
  await pickComboboxOption(evidenceForm, page, /^(?:Evidence document|Dokumen bukti)/i, new RegExp(`${tag} progress report`));
  await evidenceForm.getByRole('button', { name: localizedExact('Attach', 'Lampirkan') }).click();
  await expect(evidenceForm).toBeHidden({ timeout: 15_000 });

  // Finance creates the claim's invoice in PMO: a Draft, no ERP anywhere.
  const claims = page.getByRole('list', { name: localized('Claims & down payment', 'Klaim & uang muka|Tagihan & uang muka') });
  await claims.getByRole('button', { name: localized('Row actions', 'Tindakan baris') }).click();
  await page.getByRole('menuitem', { name: localized('Raise invoice', 'Terbitkan invoice') }).click();
  const confirm = page.getByRole('dialog', { name: localized("Create this claim's invoice\\?", 'Buat invoice tagihan ini\\?') });
  await expect(confirm).toContainText(/(?:A draft invoice is created in PMO|Draf invoice dibuat di PMO)/);
  await expectDoneOnlyAfterSave(page, ['AR-1', 'CF-FIN-3'], 'rpc/create_native_progress_claim_invoice', () => confirm.getByRole('button', { name: localized('Create invoice', 'Buat invoice') }).click());
  await expect(confirm).toBeHidden({ timeout: 15_000 });
  // A Draft bills no work yet.
  expect(await billedWork(page)).toBe('0');

  // The claim's author cannot approve; a second person — an Admin — selects it from the unified Approvals queue and approves it.
  await signIn(page, 'admin@acme.test');
  await page.goto(`/approvals?scope=invoice&q=${encodeURIComponent(`${tag} Client`)}`);
  const queueRow = page.getByTestId('approvals-queue-region').getByRole('button').filter({ hasText: `${tag} Client` });
  await expect(queueRow).toBeVisible({ timeout: 15_000 });
  await queueRow.click();
  const preview = page.getByTestId('approvals-preview-region');
  const queue = preview.getByRole('region', { name: localized('Customer invoices awaiting you', 'Invoice klien yang menunggu Anda|Faktur klien yang menunggu Anda') });
  const item = queue.getByRole('listitem').filter({ hasText: `${tag} Client` });
  await expect(item).toBeVisible({ timeout: 15_000 });
  await expect(item.getByRole('list', { name: localized('Line items', 'Item faktur|Item invoice') })).toContainText('Route survey');
  await expect(item).toContainText(/(?:Total due|Total tagihan)\s*\S*\s?222[.,]000/i);
  await page.getByTestId('decision-bar').getByRole('button', { name: localized('Approve', 'Setujui') }).click();
  // The open dialog already hides the queue row, so wait for the server's answer too, before the session or page changes.
  const approved = page.waitForResponse((response) => response.url().includes('/rpc/transition_native_sales_invoice'));
  await expectDoneOnlyAfterSave(page, 'AR-2', 'rpc/transition_native_sales_invoice', () => page.getByRole('button', { name: localized('Approve invoice', 'Setujui invoice|Setujui faktur') }).click());
  expect((await approved).ok()).toBe(true);
  await expect(queueRow).toHaveCount(0, { timeout: 15_000 });

  // Billed work moves once, to the claim's 200,000.
  await signIn(page, 'finance@acme.test');
  expect(await billedWork(page)).toBe('200000');

  // Finance records the payment in PMO; billed work does not move again.
  await page.goto('/finance/receivables?view=payments');
  await page.getByRole('button', { name: localized('Receive payment', 'Catat pembayaran') }).click();
  const form = page.getByRole('dialog');
  await pickComboboxOption(form, page, /^(?:Customer|Klien)/, new RegExp(`${tag} Client`));
  await pickComboboxOption(form, page, /^(?:Sales Invoice|Faktur Penjualan|Invoice Penjualan)/, /INV-\d{10}/);
  await form.getByLabel(localized('Amount settled', 'Jumlah yang dilunasi')).fill('222000');
  await form.getByLabel(localized('Cash received', 'Kas diterima')).fill('222000');
  await form.getByRole('button', { name: localized('Record payment', 'Catat pembayaran') }).click();
  await expect(form).toBeHidden({ timeout: 15_000 });
  // #3139: the confirmation names the invoice and the status the payment left it in.
  await expect(page.getByRole('status').filter({ hasText: /INV-\d{10}/ })).toContainText(localized('is now Paid', 'kini berstatus Dibayar'), { timeout: 15_000 });
  await page.goto('/sales-invoices');
  const search = page.getByLabel(localized('Search sales invoices', 'Cari faktur penjualan|Cari invoice penjualan'));
  await search.fill(`${tag} Client`);
  await expect(page.getByRole('row').filter({ hasText: `${tag} Client` }).getByText(localizedExact('Paid', 'Dibayar'))).toBeVisible({ timeout: 15_000 });
  expect(await billedWork(page)).toBe('200000');
});
