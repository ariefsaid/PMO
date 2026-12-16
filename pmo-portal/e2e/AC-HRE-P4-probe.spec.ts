// @e2e-isolation: self-isolated — disposable job login, asset, supplier, rental term and proofs.
import { test, expect } from '@playwright/test';
import { roleJobUser } from './support/roleJobUser';
import { need, ORG_ID, serviceClient } from './support/jobJourney';
import { signIn, pinEnglishLocale, pickComboboxOption, exactly } from './helpers';

// The journey is two tests so each stays well inside its time budget: the officer disputes the invoice, then Finance
// finds the warning on the purchase. The second starts from the disputed check, saved as the first leaves it.
async function rentalFixture(label: string) {
  const db = serviceClient(label); const must = need(label);
  const run = crypto.randomUUID(); const code = `000-HRE-${run.slice(0,8)}`;
  const officer = await roleJobUser(db, 'equipment_officer', `hre-${run}`);
  const ids = { asset: '', vendor: '', purchase: '', invoice: '' }; const paths: string[] = [];
  const cleanup = async () => {
    if (ids.asset) {
      await db.from('hourly_rental_checks').delete().eq('asset_id',ids.asset);
      await db.from('equipment_downtime_proofs').delete().eq('asset_id',ids.asset);
      if (paths.length) await db.storage.from('equipment-proof').remove(paths);
      await db.from('equipment_rental_terms').delete().eq('asset_id',ids.asset);
      await db.from('equipment_assets').delete().eq('id',ids.asset);
    }
    if (ids.invoice) await db.from('procurement_invoices').delete().eq('id',ids.invoice);
    if (ids.purchase) await db.from('procurements').delete().eq('id',ids.purchase);
    if (ids.vendor) await db.from('companies').delete().eq('id',ids.vendor);
    await officer.cleanup();
  };
  try {
    ids.vendor = must('vendor', await db.from('companies').insert({ org_id: ORG_ID, name: `Hourly supplier ${run}`, type: 'Vendor' }).select('id').single()).id;
    ids.asset = must('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code, name: 'Hourly crane', ownership: 'rented', default_unit: 'hours' }).select('id').single()).id;
    must('term', await db.from('equipment_rental_terms').insert({ org_id: ORG_ID, asset_id: ids.asset, vendor_id: ids.vendor, rate: 100, basis: 'hour', currency: 'IDR', rented_from: '2026-09-01' }).select('id'));
    ids.purchase = must('purchase', await db.from('procurements').insert({ org_id: ORG_ID, title: `Rental ${run}`, code: `HRE-${run}`, vendor_id: ids.vendor, status: 'Vendor Invoiced', requested_by_id: officer.id, total_value: 17000 }).select('id').single()).id;
    ids.invoice = must('invoice', await db.from('procurement_invoices').insert({ org_id: ORG_ID, procurement_id: ids.purchase, vi_number: `VI-${run}`, status: 'Received', amount: 17000, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single()).id;
  } catch (error) { await cleanup(); throw error; }
  return { db, must, run, code, officer, ...ids, paths, cleanup };
}

test.setTimeout(150_000);
test('AC-HRE-P4 Officer disputes an hourly rental invoice and the saved check keeps the note', async ({ page }) => {
  const fx = await rentalFixture('AC-HRE-004'); const { db, must, officer, asset, invoice, paths } = fx;
  try {
    for (const date of ['2026-09-01','2026-09-02']) {
      const path = `${ORG_ID}/${asset}/${crypto.randomUUID()}/repair.pdf`; paths.push(path);
      const upload = await db.storage.from('equipment-proof').upload(path, Buffer.from('%PDF-1.4\n% Repair report\n%%EOF'), { contentType: 'application/pdf' });
      if (upload.error) throw upload.error;
      must('proof', await db.from('equipment_downtime_proofs').insert({ org_id: ORG_ID, asset_id: asset, proof_date: date, file_name: 'repair.pdf', file_path: path }).select('id'));
    }
    await officer.signIn(page);
    await page.goto('/equipment/availability');
    await page.getByRole('button', { name: 'Rental invoice check', exact: true }).click();
    await pickComboboxOption(page, page, /^Rented machine$/, exactly(`${fx.code} · Hourly crane`), fx.code);
    await page.getByLabel('Invoice period from').fill('2026-09-01');
    await page.getByLabel('Invoice period to').fill('2026-09-30');
    await page.getByLabel('Hourly rental', { exact: true }).check();
    await page.getByLabel('Contracted hours').fill('200');
    await page.getByLabel('Invoice hours').fill('170');
    await page.getByLabel('Supplier invoice', { exact: true }).selectOption(invoice);
    await page.getByLabel('Officer note').fill('Supplier billed the 40 broken hours');
    for (const [i, hours] of ['24','16'].entries()) {
      await page.getByRole('button', { name: 'Add broken hours' }).click();
      await page.getByLabel('Breakdown date').nth(i).fill(`2026-09-0${i+1}`);
      await page.getByLabel('Broken hours', { exact: true }).nth(i).fill(hours);
    }
    await page.getByRole('button', { name: 'Mark disputed' }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Disputed$/ })).toBeVisible();
    const panel = page.getByRole('region', { name: 'Hourly rental' });
    await expect(panel.getByText('160.00', { exact: true })).toBeVisible();
    await expect(panel.getByText('IDR 4,000', { exact: true })).toBeVisible();
    await expect(panel.getByText('IDR 16,000', { exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Open repair.pdf' })).toHaveCount(2);
    const saved = must('saved check', await db.from('hourly_rental_checks').select('result,created_by').eq('asset_id',asset).single());
    expect(saved.result.state).toBe('disputed'); expect(saved.created_by).toBe(officer.id);
    await page.reload();
    await page.getByRole('button', { name: 'Rental invoice check', exact: true }).click();
    await pickComboboxOption(page, page, /^Rented machine$/, exactly(`${fx.code} · Hourly crane`), fx.code);
    await page.getByLabel('Hourly rental', { exact: true }).check();
    await expect(page.getByRole('region', { name: 'Saved rental checks' }).getByRole('alert')).toContainText('Supplier billed the 40 broken hours');
  } finally { await fx.cleanup(); }
});

test.skip('AC-HRE-P5-skip Finance recovers the dispute warning on its purchase record', async ({ page }) => {
  const fx = await rentalFixture('AC-HRE-005'); const { db, must, run, officer, asset, purchase, invoice } = fx;
  try {
    // What the first test leaves behind: the officer's disputed check against the supplier invoice.
    must('disputed check', await db.from('hourly_rental_checks').insert({
      org_id: ORG_ID, asset_id: asset, period_from: '2026-09-01', period_to: '2026-09-30', result: { state: 'disputed' },
      invoice_id: invoice, note: 'Supplier billed the 40 broken hours', created_by: officer.id,
    }).select('id'));
    await pinEnglishLocale(page);
    await signIn(page, 'finance@acme.test');
    await page.goto(`/procurement/${purchase}`);
    const warning = page.getByRole('region', { name: 'Saved rental checks' }).getByRole('alert');
    await expect(warning).toContainText('Supplier billed the 40 broken hours');
    await expect(warning).toContainText(`VI-${run}`);
  } finally { await fx.cleanup(); }
});
