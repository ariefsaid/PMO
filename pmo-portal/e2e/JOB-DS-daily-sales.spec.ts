// @e2e-isolation: self-isolated — each test creates its own projects, work orders, contract items, reports and disposable logins, and deletes them in finally. It never changes a shared setting or role.
/**
 * JOB-DS — daily sales (#3953): the screen and the export, signed in as each role that reads them.
 *
 * ⚠ THESE TESTS CANNOT RUN BEFORE THE DATABASE PART EXISTS. They ask the screen for `daily_sales_page` and
 * `daily_sales_totals`, which another story adds. They were written, not run, on the screen branch. The run on the
 * merged branch is the proof (the test box: `scripts/test-box.sh box/<name> e2e`).
 */
import { test, expect, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { readFile } from 'node:fs/promises';
import { ORG_ID, need, ok, runId, serviceClient, cleanupAll } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';

test.setTimeout(180_000);

const db = serviceClient('JOB-DS daily sales');
const MONTH = { from: '2026-11-01', to: '2026-11-30' };

interface Seeded { projectId: string; woId: string; reportIds: string[] }
const seededProjects: string[] = [];

/** A project of `managerId` with one work order, one priced contract item (rate 5 per m) and the given reports. */
async function seedProject(run: string, managerId: string, reports: Array<{ date: string; status: 'draft' | 'submitted' | 'validated'; quantity: number }>): Promise<Seeded> {
  const projectId = need('project', await db.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', project_manager_id: managerId }).select('id').single()).id;
  seededProjects.push(projectId);
  const woId = need('work order', await db.from('work_orders').insert({ org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued', issued_at: new Date().toISOString(), order_value: 10_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single()).id;
  const boq = need('contract item', await db.from('boq_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: run, description: `${run} weld`, unit: 'm', quantity: 1000, rate: 5 }).select('id').single());
  const line = need('allocation', await db.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: woId, boq_item_id: boq.id, quantity: 1000 }).select('id').single());
  const reportIds: string[] = [];
  for (const r of reports) {
    const author = (await db.from('profiles').select('id').eq('org_id', ORG_ID).neq('id', managerId).order('id').limit(1).single()).data?.id;
    const report = need('report', await db.from('daily_site_reports').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: woId, work_date: r.date, status: r.status, author_id: author,
      ...(r.status === 'validated' ? { validated_by: managerId, validated_at: new Date().toISOString() } : {}),
    }).select('id').single());
    reportIds.push(report.id);
    ok('progress line', await db.from('dsr_progress_lines').insert({
      org_id: ORG_ID, report_id: report.id, position: 1, work_order_line_id: line.id, quantity: r.quantity, unit: 'm',
      ...(r.status === 'validated' ? { frozen_rate: 5, frozen_rate_source: 'contract', frozen_amount: r.quantity * 5, frozen_at: new Date().toISOString() } : {}),
    }));
  }
  return { projectId, woId, reportIds };
}

async function removeProjects() {
  const projects = seededProjects.splice(0);
  if (projects.length === 0) return;
  const wos = ((await db.from('work_orders').select('id').in('project_id', projects)).data ?? []).map((w) => w.id as string);
  await cleanupAll(db, [
    ['daily_site_reports', 'project_id', projects],
    ['work_order_lines', 'work_order_id', wos],
    ['boq_items', 'project_id', projects],
    ['work_orders', 'project_id', projects],
    ['projects', 'id', projects],
  ]);
}
test.afterEach(removeProjects);

/** The rows of the downloaded file as objects keyed by header. */
async function readSheet(path: string): Promise<{ header: string[]; rows: Array<Record<string, unknown>> }> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await readFile(path)) as unknown as ArrayBuffer);
  const sheet = book.worksheets[0];
  const header = (sheet.getRow(1).values as unknown[]).slice(1).map(String);
  const rows: Array<Record<string, unknown>> = [];
  sheet.eachRow((row, i) => { if (i > 1) rows.push(Object.fromEntries(header.map((h, c) => [h, (row.values as unknown[])[c + 1]]))); });
  return { header, rows };
}

async function download(page: Page, name: RegExp | string) {
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name }).click();
  const file = await pending;
  const path = await file.path();
  if (!path) throw new Error('The download has no file');
  return readSheet(path);
}

const open = async (page: Page, query: string) => {
  await page.goto(`/daily-sales?from=${MONTH.from}&to=${MONTH.to}&${query}`);
  await expect(page.getByTestId('daily-sales-list')).toBeVisible({ timeout: 30_000 });
};

test('JOB-DS-1 an Executive opens one month of one project and the validated total equals the validated revenue, on screen and in the file (UJ-4, INV-5, REQ-34, REQ-36)', async ({ page }) => {
  const run = runId('ds-exec');
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('ds-exec-login') });
  try {
    const { projectId } = await seedProject(run, exec.id, [
      { date: '2026-11-10', status: 'validated', quantity: 10 },   // 50
      { date: '2026-11-11', status: 'validated', quantity: 20 },   // 100
      { date: '2026-11-12', status: 'submitted', quantity: 4 },    // in process: 20
      { date: '2026-11-13', status: 'draft', quantity: 99 },       // never listed (REQ-28)
    ]);
    await exec.signIn(page);
    await open(page, `project=${projectId}`);
    // The figure: 150 of validated revenue in 2 lines, and 20 in process in 1 line. The draft is in neither.
    await expect(page.getByTestId('daily-sales-figure-validated')).toContainText('$150');
    await expect(page.getByTestId('daily-sales-figure-validated')).toContainText('2 lines');
    await expect(page.getByTestId('daily-sales-figure-inProcess')).toContainText('$20');
    await expect(page.getByRole('columnheader', { name: 'Project' })).toHaveCount(0);   // REQ-35: one project, no project column
    await expect(page.getByRole('button', { name: 'Export 3 rows' })).toBeVisible();
    // The file: the date first, every row, and the validated revenue adds up to the figure.
    const sheet = await download(page, 'Export 3 rows');
    expect(sheet.header[0]).toBe('Date');
    expect(sheet.rows).toHaveLength(3);
    const validated = sheet.rows.filter((r) => r.Status === 'Validated').reduce((sum, r) => sum + Number(r.Revenue), 0);
    expect(validated).toBe(150);
    expect(sheet.header).not.toEqual(expect.arrayContaining([expect.stringMatching(/cost|margin/i)]));   // REQ-26
  } finally { await exec.removeLogin(); }
});

test('JOB-DS-2 the column choice is kept after a reload and the file follows it, date first (REQ-35, REQ-36)', async ({ page }) => {
  const run = runId('ds-cols');
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('ds-cols-login') });
  try {
    const { projectId } = await seedProject(run, exec.id, [{ date: '2026-11-10', status: 'validated', quantity: 10 }]);
    await exec.signIn(page);
    await open(page, `project=${projectId}`);
    await page.getByTestId('list-columns-button').click();
    await page.getByRole('menuitemcheckbox', { name: 'Foreman' }).click();      // hide a default column
    await page.getByRole('menuitemcheckbox', { name: 'Item code' }).click();    // show a hidden one
    await page.keyboard.press('Escape');
    await page.reload();
    await expect(page.getByTestId('daily-sales-list')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('columnheader', { name: 'Foreman' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Item code' })).toBeVisible();
    const sheet = await download(page, 'Export 1 rows');
    expect(sheet.header[0]).toBe('Date');
    expect(sheet.header).toContain('Item code');
    expect(sheet.header).not.toContain('Foreman');
  } finally { await exec.removeLogin(); }
});

test('JOB-DS-3 a filter with more than 1,000 rows exports the same number of rows as the button names (REQ-34)', async ({ page }) => {
  const run = runId('ds-big');
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('ds-big-login') });
  try {
    const seeded = await seedProject(run, exec.id, [{ date: '2026-11-10', status: 'submitted', quantity: 1 }]);
    const lineId = need('line', await db.from('work_order_lines').select('id').eq('work_order_id', seeded.woId).single()).id;
    const extra = Array.from({ length: 1_100 }, (_, i) => ({ org_id: ORG_ID, report_id: seeded.reportIds[0], position: i + 2, work_order_line_id: lineId, quantity: 1, unit: 'm' }));
    for (let i = 0; i < extra.length; i += 500) ok('bulk lines', await db.from('dsr_progress_lines').insert(extra.slice(i, i + 500)));
    await exec.signIn(page);
    await open(page, `project=${seeded.projectId}`);
    await expect(page.getByRole('button', { name: 'Export 1101 rows' }).or(page.getByRole('button', { name: 'Export 1,101 rows' }))).toBeVisible();
    const sheet = await download(page, /^Export 1,?101 rows$/);
    expect(sheet.rows).toHaveLength(1_101);
  } finally { await exec.removeLogin(); }
});

test('JOB-DS-4 one read fails during the export: no file, and the message gives the rows read and the reason (REQ-37)', async ({ page }) => {
  const run = runId('ds-fail');
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('ds-fail-login') });
  try {
    const { projectId } = await seedProject(run, exec.id, [{ date: '2026-11-10', status: 'validated', quantity: 10 }]);
    await exec.signIn(page);
    await open(page, `project=${projectId}`);
    // The export reads pages of 1,000 rows. Make exactly that read fail, as a lost connection does.
    await page.route('**/rest/v1/rpc/daily_sales_page', async (route) => {
      if ((route.request().postDataJSON()?.p?.limit ?? 0) === 1000) await route.abort('connectionreset');
      else await route.continue();
    });
    let downloaded = false;
    page.on('download', () => { downloaded = true; });
    await page.getByRole('button', { name: 'Export 1 rows' }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'File not created' })).toContainText(/Only 0 of 1 rows could be read/);
    expect(downloaded).toBe(false);
    await expect(page.getByRole('button', { name: 'Export again' })).toBeVisible();
  } finally { await exec.removeLogin(); }
});

test('JOB-DS-5 an Engineer sees quantities only: no rate, no revenue, no mark, on the screen, in the file and in a direct request (INV-4, REQ-26, REQ-30)', async ({ page }) => {
  const run = runId('ds-eng');
  const engineer = await jobRoleUser({ service: db, jobRole: 'quantity_surveyor', role: 'Engineer', run: runId('ds-eng-login') });
  try {
    const { projectId } = await seedProject(run, engineer.id, [{ date: '2026-11-10', status: 'validated', quantity: 10 }, { date: '2026-11-11', status: 'submitted', quantity: 4 }]);
    // An Engineer who is not the project's manager.
    await db.from('projects').update({ project_manager_id: (await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('role', 'Executive').limit(1).single()).data?.id }).eq('id', projectId);
    await engineer.signIn(page);
    await open(page, `project=${projectId}`);
    await expect(page.getByTestId('daily-sales-no-money')).toContainText('Rates and revenue are not shown for your role.');
    await expect(page.getByTestId('daily-sales-figure-validated')).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: /^(Rate|Revenue)$/ })).toHaveCount(0);
    await expect(page.getByText(/No rate|\$\d/)).toHaveCount(0);
    await expect(page.getByRole('button', { name: /without a rate/ })).toHaveCount(0);
    await page.getByTestId('list-columns-button').click();
    await expect(page.getByRole('menuitemcheckbox', { name: /^(Rate|Revenue)$/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    const sheet = await download(page, 'Export 2 rows');
    expect(sheet.header).not.toContain('Rate');
    expect(sheet.header).not.toContain('Revenue');
    // The same person asks the database directly.
    const api = serviceClient('JOB-DS engineer direct');
    ok('engineer sign-in', await api.auth.signInWithPassword({ email: engineer.email, password: engineer.password }));
    const page1 = await api.rpc('daily_sales_page', { p: { ...MONTH, project_ids: [projectId], limit: 50 } });
    expect(page1.error).toBeNull();
    const rows = (page1.data as { rows: Array<Record<string, unknown>> }).rows;
    expect(rows).toHaveLength(2);
    for (const row of rows) for (const key of ['rate', 'revenue', 'no_rate', 'stage_weight_pct', 'money_hidden']) expect(row).not.toHaveProperty(key);
    const totals = await api.rpc('daily_sales_totals', { p: { ...MONTH, project_ids: [projectId] } });
    expect((totals.data as { money_access: string }).money_access).toBe('none');
    expect(JSON.stringify(totals.data)).not.toMatch(/amounts|no_rate_lines/);
  } finally { await engineer.removeLogin(); }
});

test('JOB-DS-6 a Project Manager with managed and other projects sees locks for the other ones, and totals of the managed ones only (INV-4, REQ-24, REQ-33, REQ-35)', async ({ page }) => {
  const run = runId('ds-pm');
  const pm = await jobRoleUser({ service: db, jobRole: 'project_manager', role: 'Project Manager', run: runId('ds-pm-login') });
  try {
    const mine = await seedProject(`${run}-mine`, pm.id, [{ date: '2026-11-10', status: 'validated', quantity: 10 }]);   // 50
    const other = await seedProject(`${run}-other`, (await db.from('profiles').select('id').eq('org_id', ORG_ID).eq('role', 'Executive').limit(1).single()).data!.id, [
      { date: '2026-11-10', status: 'validated', quantity: 100 },   // 500, hidden from the Project Manager
      { date: '2026-11-11', status: 'submitted', quantity: 8 },
    ]);
    await pm.signIn(page);
    // Both projects in one list: the project column shows. The filter has no project, so other people's projects of the period appear too.
    await open(page, '');
    await expect(page.getByRole('columnheader', { name: 'Project' })).toBeVisible();
    const hiddenRow = page.getByRole('row').filter({ hasText: `${run}-other project` }).first();
    await expect(hiddenRow.getByTestId('money-hidden').first()).toContainText('Not shown');
    await expect(hiddenRow).not.toContainText(/No rate|\$0/);
    await expect(page.getByTestId('daily-sales-figure-validated')).toContainText('your projects');
    await expect(page.getByTestId('daily-sales-figure-validated')).not.toContainText('$550');
    await expect(page.getByTestId('daily-sales-hidden-caption')).toBeVisible();
    // The filter on the other project only: no figure, no Rp 0 / $0. The line counts and the export stay.
    await open(page, `project=${other.projectId}`);
    await expect(page.getByTestId('daily-sales-figure-validated')).toContainText('Not shown');
    await expect(page.getByTestId('daily-sales-figure-validated')).toContainText('1 lines');
    await expect(page.getByTestId('daily-sales-figure-validated')).not.toContainText('$');
    const sheet = await download(page, 'Export 2 rows');
    for (const row of sheet.rows) { expect(row.Rate).toBe('Not shown'); expect(row.Revenue).toBe('Not shown'); }
    // The Project Manager's own project shows money.
    await open(page, `project=${mine.projectId}`);
    await expect(page.getByTestId('daily-sales-figure-validated')).toContainText('$50');
    // Direct request: the other project's rows carry no money key at all.
    const api = serviceClient('JOB-DS pm direct');
    ok('pm sign-in', await api.auth.signInWithPassword({ email: pm.email, password: pm.password }));
    const direct = await api.rpc('daily_sales_page', { p: { ...MONTH, project_ids: [other.projectId], limit: 50 } });
    for (const row of (direct.data as { rows: Array<Record<string, unknown>> }).rows) {
      expect(row.money_hidden).toBe(true);
      for (const key of ['rate', 'revenue', 'no_rate', 'stage_weight_pct']) expect(row).not.toHaveProperty(key);
    }
  } finally { await pm.removeLogin(); }
});

test('JOB-DS-7 each filter and view shows only matching rows, the address keeps them, and Back restores them (REQ-31, REQ-32)', async ({ page }) => {
  const run = runId('ds-filter');
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('ds-filter-login') });
  try {
    const { projectId } = await seedProject(run, exec.id, [{ date: '2026-11-10', status: 'validated', quantity: 10 }, { date: '2026-11-11', status: 'submitted', quantity: 4 }]);
    await exec.signIn(page);
    await open(page, `project=${projectId}`);
    // The button names the rows of the filter; the table also holds one heading row for each day, so the rows are not counted there.
    await expect(page.getByRole('button', { name: 'Export 2 rows' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Status' }).selectOption('validated');
    await expect(page).toHaveURL(/status=validated/);
    await expect(page.getByRole('button', { name: 'Export 1 rows' })).toBeVisible();
    await expect(page.getByText('Tuesday, 10 Nov')).toBeVisible();   // the day of the validated line only
    await expect(page.getByText('Wednesday, 11 Nov')).toHaveCount(0);
    await page.goBack();
    await expect(page).not.toHaveURL(/status=validated/);
    await expect(page.getByRole('button', { name: 'Export 2 rows' })).toBeVisible();
    await expect(page.getByText('Wednesday, 11 Nov')).toBeVisible();
  } finally { await exec.removeLogin(); }
});

test('JOB-DS-8 a period without rows says so, names the period, links to Site reports and offers no export (state: empty)', async ({ page }) => {
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('ds-empty-login') });
  try {
    await exec.signIn(page);
    await page.goto('/daily-sales?from=2031-01-01&to=2031-01-31');
    await expect(page.getByText('No reports sent in January 2031')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('button', { name: 'Open site reports' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Export/ })).toHaveCount(0);   // no rows, so no export
  } finally { await exec.removeLogin(); }
});

test('JOB-DS-9 a light account cannot open daily sales and is refused a direct request (REQ-30)', async ({ page }) => {
  const foreman = await jobRoleUser({ service: db, jobRole: 'foreman', role: 'Engineer', run: runId('ds-light-login') });
  try {
    await foreman.signIn(page);
    await page.goto('/daily-sales');
    await expect(page).toHaveURL(/\/my$/);
    await expect(page.getByTestId('daily-sales-list')).toHaveCount(0);
    const api = serviceClient('JOB-DS light direct');
    ok('light sign-in', await api.auth.signInWithPassword({ email: foreman.email, password: foreman.password }));
    const refused = await api.rpc('daily_sales_page', { p: { ...MONTH, limit: 10 } });
    expect(refused.error).not.toBeNull();
    expect((await api.rpc('daily_sales_totals', { p: MONTH })).error).not.toBeNull();
  } finally { await foreman.removeLogin(); }
});
