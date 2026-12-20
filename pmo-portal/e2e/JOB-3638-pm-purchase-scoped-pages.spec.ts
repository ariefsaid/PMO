// @e2e-isolation: self-isolated — creates and deletes its own project and purchase rows.
import { test, expect } from '@playwright/test';
import ExcelJS from 'exceljs';
import { login } from './helpers';
import { ORG_ID, PM_ID, need, ok, runId, serviceClient } from './support/jobFixtures';

test('a Project Manager finds and exports a purchase beyond the first page', async ({ page }) => {
  const db = serviceClient('JOB-3638');
  const tag = runId('purchase-pages');
  const project = need('project', await db.from('projects').insert({
    org_id: ORG_ID, name: tag, status: 'Ongoing Project', project_manager_id: PM_ID,
  }).select('id').single());
  const projectId = project.id as string;
  const oldTitle = `${tag} oldest purchase`;
  try {
    const rows = Array.from({ length: 52 }, (_, i) => ({
      org_id: ORG_ID, project_id: projectId, requested_by_id: PM_ID,
      title: i === 0 ? oldTitle : `${tag} purchase ${i}`, status: 'Draft', total_value: i + 1, currency: 'USD',
      created_at: i === 0 ? '2020-01-01T00:00:00Z' : new Date(Date.now() + i * 1000).toISOString(),
    }));
    ok('purchases', await db.from('procurements').insert(rows));
    await login(page, 'pm@acme.test');
    await page.goto('/procurement?groupBy=none');
    await page.getByRole('button', { name: 'Next page', exact: true }).click();
    await expect(page).toHaveURL(/[?&]page=2(?:&|$)/);
    await expect(page.getByRole('button', { name: 'Previous page', exact: true })).toBeEnabled();
    await page.getByRole('searchbox', { name: 'Search procurements' }).fill(oldTitle);
    await expect(page.getByText(oldTitle).first()).toBeVisible({ timeout: 30_000 });
    await page.getByRole('tab', { name: 'Board' }).click();
    await expect(page.getByText(oldTitle).first()).toBeVisible();
    await page.getByRole('button', { name: 'Export & import', exact: true }).click();
    const downloading = page.waitForEvent('download');
    await page.getByRole('region', { name: 'Export & import' }).getByRole('button', { name: /export list/i }).click();
    const file = await downloading;
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(await file.path());
    expect(JSON.stringify(book.worksheets.map((sheet) => sheet.getSheetValues()))).toContain(oldTitle);
  } finally {
    ok('delete purchases', await db.from('procurements').delete().eq('project_id', projectId));
    ok('delete project', await db.from('projects').delete().eq('id', projectId));
  }
});
