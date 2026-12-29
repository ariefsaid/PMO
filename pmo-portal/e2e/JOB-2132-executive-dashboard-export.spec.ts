// @e2e-isolation: read-only — opens the dashboard and saves a file; two dashboard reads are answered with fixed rows, nothing is written.
// JOB-2132 (company health to a file): the Executive reads which projects are in trouble, refreshes the figures and saves the
// project and budget table. The two reads are fixed because the seed organisation holds no project with unknown spending and
// both lists stop at five rows, so a created project could be missing from either.
import { readFile } from 'node:fs/promises';
import { test, expect, type Page, type Route } from '@playwright/test';
import ExcelJS from 'exceljs';
import { openAppPath, signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

const PROJECTS = [
  { id: '21320000-0000-4000-8000-000000000001', name: 'JOB-2132 Community Hall', spent: 1200, ratio: 1.2 },
  { id: '21320000-0000-4000-8000-000000000002', name: 'JOB-2132 North Warehouse', spent: 400, ratio: 0.4 },
  { id: '21320000-0000-4000-8000-000000000003', name: 'JOB-2132 Access Road', spent: null, ratio: null },
] as const;
const shared = (project: (typeof PROJECTS)[number]) => ({
  id: project.id, name: project.name, client_name: null, status: 'Ongoing Project', currency: 'USD', budget: 1000, budget_currency: 'USD',
  spent: project.spent, actual_currency: 'USD', actual_complete: project.spent !== null, actual_coverage_count: project.spent === null ? 0 : 1, actual_coverage_total: 1,
});
const attention = PROJECTS.map((project) => ({
  ...shared(project), contract_value: 5000, realized_margin: null, overdue_items: 0, overdue_tasks: 0, overdue_milestones: 0, overdue_invoices: 0,
  waiting_approvals: 0, over_budget: project.ratio !== null && project.ratio > 1, budget_used_ratio: project.ratio, attention_signals: project.ratio !== null && project.ratio > 1 ? 1 : 0,
}));
const review = PROJECTS.map((project) => ({
  ...shared(project), variance: project.spent === null ? null : project.spent - 1000, actual_as_of: null, ledger_owned: true,
}));

/** Answer a read from the server with some of its fields fixed. A read still open when the test ends is dropped. */
async function patchRead(page: Page, name: string, patch: (body: Record<string, unknown>) => Record<string, unknown>) {
  await page.route(`**/rest/v1/rpc/${name}*`, async (route: Route) => {
    try {
      const response = await route.fetch({ maxRetries: 2 });
      if (!response.ok()) return await route.fulfill({ response });
      return await route.fulfill({ response, json: patch(await response.json()) });
    } catch (error) {
      if (!/disposed|has been closed|Test ended/.test(String(error))) throw error;
    }
  });
}

async function openDashboard(page: Page) {
  await patchRead(page, 'get_executive_dashboard', (body) => ({ ...body, attention_projects: attention }));
  await patchRead(page, 'my_home_needs', (body) => ({ ...body, sources: { ...(body.sources as object), budgetReview: review } }));
  await overrideProfile(page, { locale: 'en', number_locale: 'en-US' });
  await signIn(page, 'exec@acme.test');
  await openAppPath(page, '/');
  await expect(page.getByTestId('project-health')).toContainText('JOB-2132 Access Road', { timeout: 20_000 });
}

/** The saved file as one object per project, keyed by the column header. */
async function exportedRows(page: Page) {
  const downloading = page.waitForEvent('download');
  await page.getByTestId('page-header').getByRole('button', { name: 'Export', exact: true }).click();
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await readFile(await (await downloading).path()) as unknown as ArrayBuffer);
  const sheet = book.worksheets[0];
  const headers = (sheet.getRow(1).values as unknown[]).slice(1).map(String);
  const rows: Array<Record<string, unknown>> = [];
  sheet.eachRow((row, index) => {
    if (index > 1) rows.push(Object.fromEntries(headers.map((header, column) => [header, row.getCell(column + 1).value ?? ''])));
  });
  return rows;
}

test('JOB-2132 an Executive refreshes the dashboard and saves the project and budget table', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDashboard(page);
  const health = page.getByTestId('project-health');
  const row = (name: string) => health.getByRole('row', { name: new RegExp(name) });

  // On track is claimed only for the project whose spending is known.
  await expect(row('Community Hall')).toContainText('At risk');
  await expect(row('North Warehouse')).toContainText('On track');
  await expect(row('Access Road')).toContainText('Spending not known');
  await expect(row('Access Road')).toContainText('Ongoing');
  await expect(row('Access Road')).not.toContainText('On track');

  const reread = page.waitForResponse((response) => response.url().includes('/rpc/get_executive_dashboard'));
  await page.getByTestId('page-header').getByRole('button', { name: 'Refresh dashboard' }).click();
  await reread;
  await expect(row('North Warehouse')).toContainText('$400 of $1K');

  // The same projects and spending as the table; the unknown spending is a blank cell, not a zero.
  const rows = await exportedRows(page);
  expect(rows.map((line) => [line.Project, line.Budget, line.Spent])).toEqual([
    ['JOB-2132 Community Hall', 1000, 1200],
    ['JOB-2132 North Warehouse', 1000, 400],
    ['JOB-2132 Access Road', 1000, ''],
  ]);
});

test('JOB-2132 on a phone Refresh and Export are named icon buttons of at least 44 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openDashboard(page);
  await waitForFonts(page);
  for (const name of ['Export', 'Refresh dashboard']) {
    const button = page.getByTestId('page-header').getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  expect(await exportedRows(page)).toHaveLength(3);
});
