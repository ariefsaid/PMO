// @e2e-isolation: self-isolated — creates its own officer, hire vendor, rented machine, rental term and status days each run and removes them afterwards.
/**
 * #3862: an Equipment Officer checks a supplier's full-month rental bill on the 18th, with the end date the page offers.
 * Goal oracle: the period already ends on the last day of the month, the full-month bill matches the expected amount, and
 * the two days without a status are named. A month later the same machine is one tap away, with no amount carried over.
 */
import { test, expect } from '@playwright/test';
import { exactly, pickComboboxOption } from './helpers';
import { need, ORG_ID, serviceClient } from './support/jobJourney';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { roleJobUser } from './support/roleJobUser';
import { runId } from './support/jobFixtures';

test.setTimeout(180_000);
const must = need('JOB-3862');
const db = serviceClient('JOB-3862');
const NO_STATUS = [5, 6];
let code = ''; let assetId = ''; let vendorId = '';
let officer: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.beforeEach(async () => {
  code = `000-${runId('R3862')}`;
  vendorId = must('vendor', await db.from('companies').insert({ org_id: ORG_ID, name: `Hire vendor ${code}`, type: 'Vendor' }).select('id').single()).id;
  assetId = must('asset', await db.from('equipment_assets').insert({ org_id: ORG_ID, code, name: 'Excavator', default_unit: 'hours', ownership: 'rented' }).select('id').single()).id;
  must('term', await db.from('equipment_rental_terms').insert({ org_id: ORG_ID, asset_id: assetId, vendor_id: vendorId, rate: 30000, basis: 'month', currency: 'IDR', rented_from: '2026-09-01', rented_to: '2026-09-30' }).select('id'));
  must('statuses', await db.from('equipment_status_days').insert(Array.from({ length: 30 }, (_, i) => i + 1).filter((d) => !NO_STATUS.includes(d))
    .map((d) => ({ org_id: ORG_ID, asset_id: assetId, status_date: `2026-09-${String(d).padStart(2, '0')}`, status: 'ready' }))).select('id'));
  officer = await roleJobUser(db, 'equipment_officer', runId('r3862-eo'));
});
test.afterEach(async () => {
  for (const table of ['equipment_status_days', 'equipment_status_history', 'equipment_rental_terms']) await db.from(table).delete().eq('asset_id', assetId);
  await db.from('equipment_assets').delete().eq('id', assetId);
  await db.from('companies').delete().eq('id', vendorId);
  await officer?.cleanup();
  officer = undefined;
});

test('JOB-3862 the Equipment Officer checks a full-month rental bill mid-month and it matches', async ({ page }) => {
  await installJobTap(page);
  await officer!.signIn(page);
  await page.clock.setFixedTime(new Date('2026-09-18T03:00:00Z')); // the 18th, mid-morning in the organisation's time zone
  await page.goto('/equipment/availability');
  await page.getByRole('button', { name: 'Rental invoice check', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Invoice month' })).toContainText('Sep 2026');
  await expect(page.getByLabel('Invoice period from')).toHaveValue('1 Sep 2026');
  await expect(page.getByLabel('Invoice period to')).toHaveValue('30 Sep 2026');
  await pickComboboxOption(page, page, /^Rented machine$/, exactly(code), code);
  await page.getByLabel('Vendor invoice amount').fill('30000');
  await expectJobEvents(page, 'CF-EQ-3', ['user_job_started']);
  await page.getByRole('button', { name: 'Check invoice' }).click();

  const result = page.getByRole('region', { name: 'Check result' });
  await expect(result.getByText('The invoice matches the expected amount', { exact: true })).toBeVisible({ timeout: 20_000 });
  await expectJobEvents(page, 'CF-EQ-3', ['user_job_started', 'user_job_done']);
  const days = result.getByRole('list', { name: '2 days with no status, counted as rented days' });
  await expect(days.getByRole('listitem')).toHaveText([/5 Sep/, /6 Sep/]);

  await page.clock.setFixedTime(new Date('2026-10-18T03:00:00Z'));
  await page.reload();
  await page.getByRole('button', { name: 'Rental invoice check', exact: true }).click();
  await page.getByRole('group', { name: 'You checked these last month' }).getByRole('button', { name: exactly(code) }).click();
  await expect(page.getByRole('combobox', { name: /^Rented machine$/ })).toContainText(code);
  await expect(page.getByLabel('Vendor invoice amount')).toHaveValue('');
  await expect(page.getByLabel('Invoice period to')).toHaveValue('31 Oct 2026');
});
