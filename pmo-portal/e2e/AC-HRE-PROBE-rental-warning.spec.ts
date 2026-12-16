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

test('AC-HRE-PROBE Finance recovers the dispute warning on its purchase record', async ({ page }) => {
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
    await page.waitForTimeout(8000);
    console.log('PROBE-URL', page.url());
    console.log('PROBE-TEXT', JSON.stringify((await page.locator('main').innerText()).slice(0, 3000)));
    console.log('PROBE-TABS', JSON.stringify(await page.getByRole('tab').allInnerTexts()));
    console.log('PROBE-REGIONS', JSON.stringify(await page.getByRole('region').evaluateAll((e) => e.map((x) => x.getAttribute('aria-label')))));
    const warning = page.getByRole('region', { name: 'Saved rental checks' }).getByRole('alert');
    await expect(warning).toContainText('Supplier billed the 40 broken hours');
    await expect(warning).toContainText(`VI-${run}`);
  } finally { await fx.cleanup(); }
});
