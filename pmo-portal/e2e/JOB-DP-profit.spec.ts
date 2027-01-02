// @e2e-isolation: self-isolated — each run creates its own project, work order, crews, vendor, person, rates, reports and disposable logins, and deletes them after the test. It changes no shared setting or role.
/**
 * JOB-DP — daily profit. 1: the Executive finds the loss day and its cause (UJ-1), and the Project Manager reads the same day
 * without any pay (INV-4). 2: the two job roles that read every project. 3: the projects side by side and the content of the file.
 * 4: a cost group that could not be read. 5: an Engineer has no way in. Every name and amount is made up.
 *
 * July 2026 of one project: eight approved days, and one report that waits. Each day earns 1,020 and the subcontractor costs 200. On
 * the 14th the subcontractor costs 1,500. One person is paid by the month, has this project as home project and has no field record,
 * so each working day carries that person as unused capacity.
 */
import { readFile } from 'node:fs/promises';
import { test, expect, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { ORG_ID, cleanupAll, need, ok, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';

test.setTimeout(180_000);

const db = serviceClient('JOB-DP daily profit');
const DAYS = ['06', '07', '08', '09', '10', '13', '14', '15'];
const WAITING = '16';
const date = (day: string) => `2026-07-${day}`;

const made = { projects: [] as string[], orders: [] as string[], crews: [] as string[], vendors: [] as string[], people: [] as string[], classes: [] as string[] };

async function seedMonth(run: string, managerId: string, authorId: string) {
  const org = { org_id: ORG_ID };
  const currency = need('organisation', await db.from('organizations').select('default_currency').eq('id', ORG_ID).single()).default_currency as string;
  const project = need('project', await db.from('projects').insert({ ...org, name: `${run} road`, status: 'Ongoing Project', currency, project_manager_id: managerId }).select('id').single()).id as string;
  made.projects.push(project);
  const order = need('work order', await db.from('work_orders').insert({ ...org, project_id: project, title: `${run} pipe run`, status: 'Issued', issued_at: new Date().toISOString(), order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency }).select('id').single()).id as string;
  made.orders.push(order);
  const items = need('contract items', await db.from('boq_items').insert([
    { ...org, project_id: project, item_code: `${run}-p`, description: `${run} pipe`, unit: 'm', quantity: 10_000, rate: 100 },
    { ...org, project_id: project, item_code: `${run}-w`, description: `${run} weld`, unit: 'm', quantity: 10_000, rate: 1 },
  ]).select('id, item_code').order('item_code'));
  const lines = need('work order lines', await db.from('work_order_lines').insert(items.map((item) => ({ ...org, work_order_id: order, boq_item_id: item.id, quantity: 10_000 }))).select('id, boq_item_id'));
  const lineOf = (index: number) => lines.find((line) => line.boq_item_id === items[index].id)!.id as string;

  const vendor = need('vendor', await db.from('companies').insert({ ...org, name: `${run} welders`, type: 'Vendor' }).select('id').single()).id as string;
  made.vendors.push(vendor);
  const crew = need('crew', await db.from('crews').insert({ ...org, code: run.slice(-12), name: `${run} vendor crew`, kind: 'vendor', vendor_company_id: vendor }).select('id').single()).id as string;
  made.crews.push(crew);
sqlAsOwner(`insert into public.subcontractor_rate_lines (org_id, vendor_company_id, boq_item_id, unit, rate, currency, effective_from, version)
    values ('${ORG_ID}', '${vendor}', '${items[1].id}', 'm', 10, '${currency}', '2026-01-01', 1);`);

  const person = `${run} Ayu Lestari`;
  const worker = need('person', await db.from('people').insert({ ...org, kind: 'own', code: run.slice(-12), name: person }).select('id').single()).id as string;
  made.people.push(worker);
  const costClass = need('cost class', await db.from('labour_cost_classes').insert({ ...org, code: run.replace(/-/g, '_'), name: `${run} class` }).select('id').single()).id as string;
  made.classes.push(costClass);
  ok('monthly rate', await db.from('labour_cost_rates').insert({ ...org, subject_kind: 'person', worker_id: worker, class_id: costClass, basis: 'monthly', amount: 2_300, effective_from: '2026-01-01' }));
  ok('home project', await db.from('people_home_projects').insert({ ...org, worker_id: worker, project_id: project, starts_on: '2026-07-01' }));

  for (const day of [...DAYS, WAITING]) {
    const validated = day !== WAITING;
    const report = need('report', await db.from('daily_site_reports').insert({
      ...org, project_id: project, work_order_id: order, work_date: date(day), status: validated ? 'validated' : 'submitted', author_id: authorId,
      ...(validated ? { validated_by: managerId, validated_at: new Date().toISOString() } : {}),
    }).select('id').single()).id as string;
    const metres = day === '14' ? 150 : 20;
    const frozen = (rate: number, quantity: number) => (validated ? { frozen_rate: rate, frozen_rate_source: 'contract', frozen_amount: rate * quantity, frozen_at: new Date().toISOString() } : {});
    ok('progress', await db.from('dsr_progress_lines').insert([
      { ...org, report_id: report, position: 1, work_order_line_id: lineOf(0), quantity: 10, unit: 'm', ...frozen(100, 10) },
      { ...org, report_id: report, position: 2, work_order_line_id: lineOf(1), quantity: metres, unit: 'm', crew_id: crew, ...frozen(1, metres) },
    ]));
  }
  return { project, person, name: `${run} road` };
}

test.afterEach(async () => {
  const take = (key: keyof typeof made) => made[key].splice(0);
  const [projects, orders, crews, vendors, people, classes] = (['projects', 'orders', 'crews', 'vendors', 'people', 'classes'] as const).map(take);
  // A vendor rate is written and removed by the database owner only.
  if (vendors.length > 0) sqlAsOwner(`delete from public.subcontractor_rate_lines where vendor_company_id in (${vendors.map((id) => `'${id}'`).join(', ')});`);
  await cleanupAll(db, [
    ['people_home_projects', 'worker_id', people],
    ['labour_cost_rates', 'worker_id', people],
    ['people', 'id', people],
    ['labour_cost_classes', 'id', classes],
    ['daily_site_reports', 'project_id', projects],
    ['crews', 'id', crews],
    ['work_order_lines', 'work_order_id', orders],
    ['boq_items', 'project_id', projects],
    ['work_orders', 'project_id', projects],
    ['projects', 'id', projects],
    ['companies', 'id', vendors],
  ]);
});

/** A second project without work: every day of its July costs nothing. It stands beside the busy one in the list and in the file. */
async function seedQuietProject(run: string, managerId: string) {
  const currency = need('organisation', await db.from('organizations').select('default_currency').eq('id', ORG_ID).single()).default_currency as string;
  const name = `${run} yard`;
  made.projects.push(need('quiet project', await db.from('projects').insert({ org_id: ORG_ID, name, status: 'Ongoing Project', currency, project_manager_id: managerId }).select('id').single()).id as string);
  return name;
}
const menuEntry = (page: Page) => page.getByRole('navigation', { name: /primary navigation/i }).getByRole('link', { name: 'Daily profit' });
/** The rows of the file as objects keyed by the header. */
async function linesOf(path: string): Promise<Record<string, unknown>[]> {
  const book = new ExcelJS.Workbook();
  await book.xlsx.load((await readFile(path)) as unknown as ArrayBuffer);
  const [header, ...rows] = book.worksheets[0].getSheetValues().filter(Boolean) as unknown[][];
  return rows.map((row) => Object.fromEntries(header.slice(1).map((name, column) => [String(name), row[column + 1]])));
}
const JULY = 'from=2026-07-01&to=2026-07-31';

const openDay = async (page: Page, day: string) => {
  await page.getByTestId(`daily-profit-day-${date(day)}`).getByRole('link').click();
  const panel = page.getByRole('dialog');
  await expect(panel.getByTestId('daily-profit-day-groups')).toBeVisible({ timeout: 30_000 });
  return panel;
};

test('JOB-DP-1 an Executive finds the loss day of a month and its cause, and the Project Manager reads the same day without pay (UJ-1, REQ-28, REQ-29, INV-4)', async ({ page }) => {
  const run = runId('dp');
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('dp-exec') });
  const manager = await jobRoleUser({ service: db, jobRole: 'project_manager', role: 'Project Manager', run: runId('dp-pm') });
  try {
    const month = await seedMonth(run, manager.id, exec.id);
    const address = `/daily-profit?project=${month.project}&from=2026-07-01&to=2026-07-31`;

    await test.step('the Executive sees each day, the open day with its expected profit, and the trend', async () => {
      await exec.signIn(page);
      await page.goto(address);
      await expect(page.getByTestId('daily-profit-days')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('Showing 31 of 31 days')).toBeVisible();
      await expect(page.getByTestId('daily-profit-findings')).toContainText('1 day not complete');
      await expect(page.getByTestId(`daily-profit-day-${date(WAITING)}`)).toContainText('Expected profit');
      await expect(page.getByTestId('daily-profit-summary')).toContainText('from 8 complete days');
      await expect(page.getByTestId('daily-profit-summary')).toContainText('Positive');
      await expect(page.getByTestId('daily-profit-figure-fixed')).toContainText('with unused capacity');
    });
    await shotBoth(page, 'profit-01');
    await page.goto(address + '&panel=leftOut'); await page.waitForTimeout(3000); await shotBoth(page, 'profit-leftout'); await page.goto('/daily-profit?from=2026-07-01&to=2026-07-31'); await page.waitForTimeout(3000); await shotBoth(page, 'profit-projects'); await page.goto(address);

    await test.step('the 14th is the one loss day, and the cause is the subcontractor', async () => {
      const row = page.getByTestId(`daily-profit-day-${date('14')}`);
      await expect(row).toContainText('Loss day');
      await expect(page.getByTestId(`daily-profit-day-${date('13')}`)).not.toContainText('Loss day');
      const panel = await openDay(page, '14');
      await expect(page).toHaveURL(/day=2026-07-14/);
      await expect(panel.getByTestId('daily-profit-day-figures')).toContainText('−');
      const group = panel.getByTestId('daily-profit-group-subcontractors');
      await expect(group).toContainText('Largest');
      await expect(group).toContainText('1,500');
      await expect(panel).toContainText(`${run} welders`);
      await expect(panel).toContainText('Estimate, bill not yet here');
      await expect(panel).toContainText(month.person);
      await expect(panel.getByRole('link', { name: 'Open report' })).toBeVisible();
      await panel.getByRole('button', { name: 'Close' }).last().click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(page).not.toHaveURL(/day=/);
    });
    await shotBoth(page, 'profit-02');

    await test.step('the Project Manager opens the same day: totals, a lock line, and no person and no unused amount', async () => {
      await manager.signIn(page);
      // What the browser receives counts, not only what it draws.
      const answers: string[] = [];
      page.on('response', async (response) => { if (/\/rpc\/daily_profit_/.test(response.url())) answers.push(await response.text().catch(() => '')); });
      await page.goto(address);
      await expect(page.getByTestId('daily-profit-days')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('daily-profit-figure-fixed')).not.toContainText('unused capacity');
      const panel = await openDay(page, '14');
      await expect(panel.getByTestId('daily-profit-group-subcontractors')).toContainText('1,500');
      await expect(panel.getByText('Details of people are not shown for your role. Only the total is shown.').first()).toBeVisible();
      await expect(panel).toContainText('1 person without a field record');
      await expect(panel).not.toContainText('Unused capacity');
      await expect(panel).not.toContainText('Ayu Lestari');
      expect(answers.length).toBeGreaterThan(1);
      expect(answers.join('\n')).not.toContain('Ayu Lestari');
      expect(answers.join('\n')).not.toMatch(/"unused"\s*:\s*[1-9]/);
    });
    await shotBoth(page, 'profit-03');
  } finally {
    await exec.removeLogin();
    await manager.removeLogin();
  }
});

for (const [jobRole, title] of [['project_control_manager', 'Project Control Manager'], ['operational_manager', 'Operational Manager']] as const) {
  test(`JOB-DP-2 a ${title} opens daily profit from the menu and reads a loss day of a project that another person manages, without pay (REQ-28, INV-4)`, async ({ page }) => {
    const reader = await jobRoleUser({ service: db, jobRole, run: runId('dp-job') });
    const manager = await jobRoleUser({ service: db, jobRole: 'project_manager', role: 'Project Manager', run: runId('dp-pm') });
    try {
      const month = await seedMonth(runId('dp'), manager.id, reader.id);
      await reader.signIn(page);
      await menuEntry(page).click();
      await expect(page).toHaveURL(/\/daily-profit/);
      await expect(page.getByTestId('daily-profit-projects')).toBeVisible({ timeout: 30_000 });
      await page.goto(`/daily-profit?project=${month.project}&${JULY}`);
      await expect(page.getByTestId(`daily-profit-day-${date('14')}`)).toContainText('Loss day', { timeout: 30_000 });
      await expect(page.getByTestId('daily-profit-figure-fixed')).not.toContainText('unused capacity');
      const panel = await openDay(page, '14');
      await expect(panel.getByTestId('daily-profit-group-subcontractors')).toContainText('1,500');
      await expect(panel.getByText('Details of people are not shown for your role. Only the total is shown.').first()).toBeVisible();
      await expect(panel).not.toContainText('Ayu Lestari');
    } finally {
      await reader.removeLogin();
      await manager.removeLogin();
    }
  });
}

test('JOB-DP-3 an Executive compares the projects side by side and exports every day of them in one file (REQ-41, REQ-42)', async ({ page }) => {
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('dp-exec') });
  const manager = await jobRoleUser({ service: db, jobRole: 'project_manager', role: 'Project Manager', run: runId('dp-pm') });
  try {
    const run = runId('dp');
    const month = await seedMonth(run, manager.id, exec.id);
    const quiet = await seedQuietProject(run, manager.id);
    await exec.signIn(page);
    await page.goto(`/daily-profit?${JULY}`);

    const rows = page.getByTestId('daily-profit-projects');
    await expect(rows).toContainText(quiet, { timeout: 30_000 });
    const busy = page.getByTestId(`daily-profit-project-${month.project}`);
    await expect(busy).toContainText('1 day');
    await expect(busy).toContainText('Positive');
    await expect(page.getByTestId('daily-profit-figure-profit')).toContainText('Profit, all projects');

    const reads: string[] = [];
    page.on('request', (request) => { const name = /\/rpc\/(daily_profit_\w+)/.exec(request.url())?.[1]; if (name) reads.push(name); });
    const downloading = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export', exact: true }).click();
    const lines = await linesOf((await (await downloading).path())!);
    expect(reads).toEqual(['daily_profit_projects']);

    const mine = lines.filter((line) => line.Project === month.name);
    expect([mine.length, lines.filter((line) => line.Project === quiet).length]).toEqual([31, 31]);
    // The 14th: revenue 1,150, the person 100 and the subcontractor 1,500. The 13th earns 1,020 and costs 300.
    const loss = mine.filter((line) => String(line.Status).includes('Loss day'));
    expect(loss).toHaveLength(1);
    expect(loss[0]).toMatchObject({ Revenue: 1_150, 'Fixed cost': 100, 'Variable cost': 1_500, Estimate: 1_500, Profit: -450 });
    expect(mine.filter((line) => line.Profit === 720)).toHaveLength(7);
    expect(JSON.stringify(lines)).not.toContain('Ayu Lestari');
  } finally {
    await exec.removeLogin();
    await manager.removeLogin();
  }
});

test('JOB-DP-4 a day whose cost group could not be read shows no profit and no period total, and a new read brings them back (REQ-43)', async ({ page }) => {
  const exec = await jobRoleUser({ service: db, jobRole: 'executive', role: 'Executive', run: runId('dp-exec') });
  const manager = await jobRoleUser({ service: db, jobRole: 'project_manager', role: 'Project Manager', run: runId('dp-pm') });
  try {
    const month = await seedMonth(runId('dp'), manager.id, exec.id);
    // No stored data makes a cost group fail, and 3292 proves the failure in the database. Here the first answer takes the shape
    // that the database gives then, and the second one passes untouched.
    let failed = false;
    await page.route('**/rpc/daily_profit_page', async (route) => {
      if (failed) { await route.continue(); return; }
      failed = true;
      const response = await route.fetch();
      const answer = await response.json();
      const day = answer.days.find((one: { date: string }) => one.date === date('13'));
      Object.assign(day, { failed: true, variable: null, cost: null, profit: null, margin: null, counted: false });
      Object.assign(day.byGroup.materials, { failed: true, amount: null, unused: null, peopleCount: null });
      Object.assign(answer.summary, { revenue: null, fixed: null, variable: null, unused: null, profit: null, margin: null, failedDays: 1 });
      await route.fulfill({ response, json: answer });
    });
    await exec.signIn(page);
    await page.goto(`/daily-profit?project=${month.project}&${JULY}`);
    const row = page.getByTestId(`daily-profit-day-${date('13')}`);
    await expect(row).toContainText('Materials and consumables: failed to read', { timeout: 30_000 });
    await expect(row).toContainText('Not shown');
    await expect(page.getByTestId('daily-profit-figure-profit')).toContainText('Not shown');
    await expect(page.getByTestId('daily-profit-figure-profit')).toContainText('1 day could not be read');
    await expect(page.getByTestId(`daily-profit-day-${date('14')}`)).toContainText('Loss day');
    await row.getByRole('button', { name: 'Try again' }).click();
    await expect(row).toContainText('720');
    await expect(row).not.toContainText('Not shown');
    await expect(page.getByTestId('daily-profit-figure-profit')).not.toContainText('Not shown');
  } finally {
    await exec.removeLogin();
    await manager.removeLogin();
  }
});

test('JOB-DP-5 an Engineer has no menu entry, and the address of the page shows no figure and asks for none (REQ-28)', async ({ page }) => {
  const engineer = await jobRoleUser({ service: db, jobRole: 'engineer', role: 'Engineer', run: runId('dp-eng') });
  try {
    await engineer.signIn(page);
    await expect(page.getByRole('navigation', { name: /primary navigation/i }).getByRole('link', { name: 'Daily sales' })).toBeVisible();
    await expect(menuEntry(page)).toHaveCount(0);
    const reads: string[] = [];
    page.on('request', (request) => { if (/\/rpc\/daily_profit_/.test(request.url())) reads.push(request.url()); });
    await page.goto(`/daily-profit?${JULY}`);
    await expect(page.getByText('Your role does not read daily profit.')).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('daily-profit-figure-profit')).toHaveCount(0);
    expect(reads).toEqual([]);
  } finally {
    await engineer.removeLogin();
  }
});

async function shotBoth(page: import('@playwright/test').Page, name: string) {
  const before = page.viewportSize();
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    await page.setViewportSize({ width, height }).catch(() => {});
    await page.waitForTimeout(700);
    await page.screenshot({ path: `/tmp/dp-shots/${name}-${width}.png`, fullPage: true }).catch(() => {});
  }
  if (before) await page.setViewportSize(before).catch(() => {});
  await page.waitForTimeout(300);
}
