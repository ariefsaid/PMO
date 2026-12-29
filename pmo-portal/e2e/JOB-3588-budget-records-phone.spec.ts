// @e2e-isolation: self-isolated — owns a disposable organisation, a Project Manager login, one project, its budget, two purchases and one paid claim; removes them in finally.
// #3588: on a phone, a project manager sees every record behind a category's spending with its amount, opens a supplier invoice,
// and Back returns to the same category. From a year's forecast the records are one tap away and Back returns to that year.
import { test, expect } from '@playwright/test';
import { serviceClient, need, orgToday } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { managedProject } from './support/managedProject';

test.setTimeout(180_000);
test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

test('JOB-3588 a project manager opens the supplier invoice behind the spending on a phone and returns to the same category and year', async ({ page }) => {
  const db = serviceClient('JOB-3588');
  const must = need('JOB-3588');
  const day = orgToday();
  const year = day.slice(0, 4);
  const org = must('organisation', await db.from('organizations').insert({
    name: `Budget records ${crypto.randomUUID()}`, default_currency: 'EUR', built_in_roles_enabled: true, management_views_enabled: true,
  }).select('id').single());
  let manager: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    manager = await createJobRoleUser(db, org.id, 'project_manager');
    const project = must('project', await db.from('projects').insert(managedProject(manager.id, {
      org_id: org.id, name: 'Quay repair', status: 'Ongoing Project', currency: 'EUR', contract_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0,
    })).select('id').single());
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Quay budget', version: 1, status: 'Draft', currency: 'EUR',
    }).select('id').single());
    must('budget line', await db.from('budget_line_items').insert({
      org_id: org.id, budget_version_id: version.id, category: 'Materials', budgeted_amount: 1_000, fiscal_year: year,
    }).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id').single());
    const vendor = must('supplier', await db.from('companies').insert({ org_id: org.id, name: 'Plate Works', type: 'Vendor' }).select('id').single());
    const purchase = async (title: string, category: string) => must(title, await db.from('procurements').insert({
      org_id: org.id, project_id: project.id, title, status: 'Vendor Invoiced', requested_by_id: manager!.id, vendor_id: vendor.id,
      budget_category: category, currency: 'EUR', total_value: 1_000,
    }).select('id').single()).id as string;
    const plates = await purchase('Steel plates', 'Materials');
    const invoice = must('invoice', await db.from('procurement_invoices').insert({
      org_id: org.id, procurement_id: plates, vi_number: 'VI-3588', invoice_date: day, status: 'Received', amount: 500, currency: 'EUR',
      tax_treatment: 'exclusive', tax_amount: 50,
    }).select('id').single());
    const paint = await purchase('Harbour paint', 'Materials');
    const crane = await purchase('Crane hire', 'Subcontractors');
    must('payments', await db.from('payments').insert([
      { org_id: org.id, procurement_id: plates, invoice_id: invoice.id, status: 'Paid', date: day, amount: 550, currency: 'EUR' },
      { org_id: org.id, procurement_id: paint, invoice_id: null, status: 'Paid', date: day, amount: 75, currency: 'EUR' },
      { org_id: org.id, procurement_id: crane, invoice_id: null, status: 'Paid', date: day, amount: 40, currency: 'EUR' },
    ]).select('id'));
    const at = new Date().toISOString();
    must('paid claim', await db.from('expense_claims').insert({
      org_id: org.id, kind: 'claim', claimant_id: manager.id, project_id: project.id, budget_category: 'Materials', title: 'Fender bolts',
      amount: 1_250, currency: 'EUR', status: 'Paid', submitted_at: at, approved_at: at, paid_at: at, paid_on: day,
    }).select('id'));

    await manager.signIn(page);
    await page.goto(`/projects/${project.id}/budget`);
    await page.getByRole('button', { name: 'Open Materials budget details' }).tap();
    const details = page.getByRole('dialog', { name: 'Materials' });
    const records = details.getByRole('region', { name: 'Records behind the spending' });
    // Largest first: the claim, the invoice before tax, and the purchase paid without an invoice. Together they are all of Spent.
    await expect(records.getByRole('link')).toHaveText(['Fender bolts', 'VI-3588', 'Harbour paint']);
    for (const amount of ['€1,250', '€500', '€75']) await expect(records.getByText(amount, { exact: true })).toBeVisible();
    await expect(details.getByText('€1,825', { exact: true })).toBeVisible();
    await expect(records.getByText(/no record|do not add up/)).toHaveCount(0);

    const place = page.url();
    await records.getByRole('link', { name: 'VI-3588' }).tap();
    await expect(page).toHaveURL(new RegExp(`/procurement/${plates}/timeline`));
    await expect(page.getByRole('heading', { name: 'Steel plates' }).first()).toBeVisible();
    await expect(page.getByText('VI-3588').first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(place);
    await expect(records.getByRole('link', { name: 'VI-3588' })).toBeVisible();
    await expect(details.getByText('EUR · excl. tax')).toBeVisible();

    await details.getByRole('button', { name: 'Open Forecast' }).tap();
    const period = page.getByRole('region', { name: 'Forecast' }).getByRole('combobox', { name: 'Fiscal year' });
    const wanted = await period.getByRole('option').filter({ hasText: year }).first().getAttribute('value');
    await period.selectOption(wanted!);
    await page.getByRole('button', { name: 'Open Materials forecast details' }).tap();
    const forecast = page.getByRole('dialog', { name: 'Materials' });
    await expect(forecast.getByText('The records are listed for all years together.')).toBeVisible();
    const forecastPlace = page.url();
    await forecast.getByRole('link', { name: 'See the records' }).tap();
    await expect(records.getByRole('link', { name: 'Fender bolts' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(forecastPlace);
    await expect(forecast.getByRole('link', { name: 'See the records' })).toBeVisible();
    await forecast.getByRole('button', { name: 'Close' }).tap();
    await expect(period.getByRole('option', { selected: true })).toContainText(year);
    await expect(page.getByText('EUR · excl. tax').first()).toBeVisible();
  } finally {
    removeJobOrganization(org.id);
    await manager?.remove();
  }
});
