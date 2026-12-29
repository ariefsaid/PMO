// @e2e-isolation: self-isolated — each test owns a disposable organisation, an Executive login, one project and its records; removes them in finally.
// #2482: the invoiced figure agrees on every screen that shows it, and so does the budget-used figure. An unknown figure
// shows as unknown, never as zero.
// The fixture keeps the definitions equal: one contract invoice, dated today, on a contract priced before tax. These
// differ on purpose and are not compared: the project Overview's "Money position" states Invoiced with tax (#2204), the
// home tile covers the chosen period only, and Reports also counts billing outside the contract.
// Amounts stay under 1,000 because the tiles round larger ones. The 55 of tax makes a mixed-up tax basis visible.
import { test, expect, type Locator, type Page } from '@playwright/test';
import { serviceClient, need, orgToday } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

const FIRST_LOAD = { timeout: 30_000 };
/** 500 before tax, however the screen writes the currency; never 1,500, 5,000 or 555. */
const NET_500 = /(?:€|EUR\s?)500(?:\.00)?(?![\d,.])/;

interface Case { invoice: { amount: number | null; tax: number }; claimCurrency: string }

/** One project with a 1,000 budget, one paid claim of 250, one invoice and one purchase waiting for approval. */
async function withProject({ invoice, claimCurrency }: Case, run: (ids: { project: string; purchase: string }) => Promise<void>, page: Page) {
  const db = serviceClient('JOB-2482');
  const must = need('JOB-2482');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Agreeing figures ${crypto.randomUUID()}`, default_currency: 'EUR', built_in_roles_enabled: true, management_views_enabled: true,
  }).select('id').single());
  let executive: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    executive = await createJobRoleUser(db, org.id, 'executive');
    const project = must('project', await db.from('projects').insert({
      org_id: org.id, name: 'Quay repair', status: 'Ongoing Project', currency: 'EUR', contract_value: 10_000, tax_treatment: 'exclusive', tax_amount: 1_100,
    }).select('id').single());
    must('invoice', await db.from('sales_invoices').insert({
      org_id: org.id, project_id: project.id, si_number: 'SI-2482', invoice_date: orgToday(), status: 'Unpaid', currency: 'EUR',
      amount: invoice.amount, tax_treatment: 'exclusive', tax_amount: invoice.tax,
    }).select('id'));
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Quay budget', version: 1, status: 'Draft', currency: 'EUR',
    }).select('id').single());
    must('budget line', await db.from('budget_line_items').insert({
      org_id: org.id, budget_version_id: version.id, category: 'Materials', budgeted_amount: 1_000,
    }).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id').single());
    const paidAt = new Date().toISOString();
    must('paid claim', await db.from('expense_claims').insert({
      org_id: org.id, kind: 'claim', claimant_id: executive.id, project_id: project.id, budget_category: 'Materials', title: 'Site materials',
      amount: 250, currency: claimCurrency, status: 'Paid', submitted_at: paidAt, approved_at: paidAt, paid_at: paidAt, paid_on: orgToday(),
    }).select('id'));
    const purchase = must('purchase', await db.from('procurements').insert({
      org_id: org.id, title: 'Fender rubber', project_id: project.id, requested_by_id: executive.id, status: 'Requested',
      total_value: 100, budget_category: 'Materials', currency: 'EUR',
    }).select('id').single());
    await executive.signIn(page);
    await run({ project: project.id, purchase: purchase.id });
  } finally {
    removeJobOrganization(org.id);
    await executive?.remove();
  }
}

/** The project's cell under a named column, so a dash in a neighbouring column cannot answer for it. */
async function cellUnder(table: Locator, column: string): Promise<Locator> {
  const row = table.getByRole('row').filter({ hasText: 'Quay repair' }).first();
  await expect(row).toBeVisible(FIRST_LOAD);
  const headers = table.getByRole('columnheader');
  await expect(headers.filter({ hasText: column })).toHaveCount(1);
  const index = (await headers.allTextContents()).findIndex((text) => text.includes(column));
  return row.locator('th, td, [role="cell"], [role="gridcell"], [role="rowheader"]').nth(index);
}

const contractInvoiced = async (page: Page, project: string) => {
  await page.goto(`/projects/${project}/contract`);
  return page.getByRole('region', { name: 'Contract', exact: true }).getByRole('listitem', { name: /^Invoiced / });
};

const reports = async (page: Page) => {
  await page.goto('/finance/reports');
  const table = page.getByTestId('management-pack-table-card');
  await expect(table).toBeVisible(FIRST_LOAD);
  return { tile: page.getByTestId('pack-figure-invoicedToDate'), row: table.getByRole('row').filter({ hasText: 'Quay repair' }).first().getByTestId('pack-cell-invoicedToDate') };
};

const home = async (page: Page) => {
  await page.goto('/');
  const figures = page.getByRole('region', { name: 'Company figures' });
  await expect(figures).toBeVisible(FIRST_LOAD);
  return figures.getByRole('link', { name: 'Invoiced', exact: true });
};

/** The home page's project list. It reads when it comes near the viewport, so scroll to it as a person would. */
const portfolioBilled = async (page: Page) => {
  const portfolio = page.getByTestId('project-portfolio-table');
  await expect(portfolio).toBeAttached(FIRST_LOAD);
  await portfolio.scrollIntoViewIfNeeded();
  return cellUnder(portfolio, 'Billed');
};

const budgetTab = async (page: Page, project: string) => {
  await page.goto(`/projects/${project}/budget`);
  const figures = page.getByTestId('project-budget-figures');
  await expect(figures).toBeVisible(FIRST_LOAD);
  return figures;
};

const projectListBudgetUsed = async (page: Page) => {
  await page.goto('/projects?view=table');
  return cellUnder(page.getByTestId('projects-table-container'), '% of budget used');
};

const approvalPanel = async (page: Page, purchase: string) => {
  await page.goto(`/procurement/${purchase}`);
  await expect(page.getByRole('heading', { name: 'Budget impact' })).toBeVisible(FIRST_LOAD);
  return page.getByTestId('budget-impact-parts');
};

test('JOB-2482 invoiced and budget used read the same on every screen that shows them', async ({ page }) => {
  await withProject({ invoice: { amount: 500, tax: 55 }, claimCurrency: 'EUR' }, async (ids) => {
    await test.step('invoiced: Contract tab, Reports, home tile and home project list', async () => {
      await expect(await contractInvoiced(page, ids.project)).toHaveAccessibleName(NET_500, FIRST_LOAD);
      const pack = await reports(page);
      await expect(pack.row).toHaveText(NET_500);
      await expect(pack.tile.getByText(NET_500).first()).toBeVisible();
      const invoiced = await home(page);
      await expect(invoiced.locator('xpath=ancestor::*[@data-kpi-tile][1]').getByText(NET_500).first()).toBeVisible(FIRST_LOAD);
      await expect(await portfolioBilled(page)).toHaveText(NET_500);
    });
    await test.step('budget used: Budget tab, project Overview, project list and approval panel', async () => {
      await expect((await budgetTab(page, ids.project)).getByText(/^25% Budget used/).first()).toBeVisible(FIRST_LOAD);
      await page.goto(`/projects/${ids.project}`);
      await expect(page.getByTestId('budget-total-row').getByLabel('The project uses 25% of budget')).toBeVisible(FIRST_LOAD);
      await expect((await projectListBudgetUsed(page)).getByLabel('25% of Active budget before tax')).toBeVisible();
      const parts = await approvalPanel(page, ids.purchase);
      const used = parts.locator('div').filter({ has: page.getByText('Budget used', { exact: true }) });
      await expect(used.getByText('25%', { exact: true })).toBeVisible(FIRST_LOAD);
    });
  }, page);
});

// The invoice has no amount yet. The claim was paid in another currency, so spending has no one total.
const UNKNOWN: Case = { invoice: { amount: null, tax: 0 }, claimCurrency: 'USD' };

test('JOB-2482 an unknown invoiced or budget-used figure shows as unknown, never as zero', async ({ page }) => {
  await withProject(UNKNOWN, async (ids) => {
    await test.step('invoiced: Contract tab, Reports total and home', async () => {
      await expect(await contractInvoiced(page, ids.project)).toHaveAccessibleName(/^Invoiced —/, FIRST_LOAD);
      const { tile } = await reports(page);
      await expect(tile).toContainText('—');
      await expect(tile).toContainText('Unknown');
      await expect(tile).not.toContainText(/(?:€|EUR\s?)0/);
      // The home page leaves an unknown tile out and names it in its one line about hidden figures.
      const invoiced = await home(page);
      const hidden = page.getByTestId('figures-hidden').filter({ hasText: 'Invoiced' }).first();
      await expect(hidden).toBeVisible(FIRST_LOAD);
      await expect(invoiced).toHaveCount(0);
    });
    await test.step('budget used: Budget tab, project Overview, project list and approval panel', async () => {
      await expect((await budgetTab(page, ids.project)).getByText(/^— Budget used/).first()).toBeVisible(FIRST_LOAD);
      await page.goto(`/projects/${ids.project}`);
      await expect(page.getByText(/^Budget (?:€|EUR\s?)1(?:,000|K)$/).first()).toBeVisible(FIRST_LOAD);
      await expect(page.getByTestId('budget-total-row')).toHaveCount(0);
      await expect(await projectListBudgetUsed(page)).toHaveText('—');
      // The panel leaves Budget used out and says that spending is what it does not know.
      const parts = await approvalPanel(page, ids.purchase);
      await expect(page.getByText(/^Without spending: /).first()).toBeVisible(FIRST_LOAD);
      await expect(parts.getByText('Budget used', { exact: true })).toHaveCount(0);
    });
  }, page);
});

// Known fault found while writing #2482: with the same invoice, these two project rows print zero while the total beside
// them says unknown. The facts of an invoice with no amount carry no project, so the correction needs a database change.
// Each test asserts the correct result. `test.fail()` comes after the page has loaded, so a broken fixture still fails
// the run, and the correction turns the test red until the marker is removed.
test('JOB-2482 the Reports project row shows an unknown invoiced figure as unknown', async ({ page }) => {
  await withProject(UNKNOWN, async () => {
    const { row } = await reports(page);
    await expect(row).toBeVisible();
    test.fail(true, '#2482: the project row prints 0 for an invoice with no amount');
    await expect(row).toHaveText(/^—/);
  }, page);
});

test('JOB-2482 the home project list shows an unknown billed figure as unknown', async ({ page }) => {
  await withProject(UNKNOWN, async () => {
    await home(page);
    const billed = await portfolioBilled(page);
    await expect(billed).toBeVisible();
    test.fail(true, '#2482: the project row prints 0 for an invoice with no amount');
    await expect(billed).toHaveText(/^—/);
  }, page);
});
