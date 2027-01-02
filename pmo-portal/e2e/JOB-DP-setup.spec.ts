// @e2e-isolation: self-isolated — each run creates its own projects, people, machines, rate and disposable logins, and deletes them after the test. It changes no shared setting or role.
/**
 * JOB-DP setup — where the working days without a field record are charged, and what an owned machine costs (UJ-3, REQ-05 to REQ-09).
 * The HR Officer gives a person a home project and imports a file, and sees no amount. A Project Manager imports the same file:
 * the people fields work and the home project columns are not offered. The Equipment Manager enters the monthly cost of an owned
 * machine and moves it from 1 November. Every name and amount is made up.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { ORG_ID, cleanupAll, need, ok, ownProject, runId, serviceClient, sqlAsOwner } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { orgDay } from './support/orgDay';
import { exactly, pickComboboxOption } from './helpers';

test.setTimeout(180_000);
const db = serviceClient('JOB-DP setup');
const org = { org_id: ORG_ID };
const made = { projects: [] as string[], people: [] as string[], classes: [] as string[], assets: [] as string[], prefixes: [] as string[] };

async function project(name: string) {
  const id = await ownProject(db, name);
  made.projects.push(id);
  const code = name.replace(/\s+/g, '-').toUpperCase();
  ok('project code', await db.from('projects').update({ code }).eq('id', id));
  return { id, name, code };
}
async function person(code: string, name: string) {
  const id = need('person', await db.from('people').insert({ ...org, kind: 'own', code, name }).select('id').single()).id as string;
  made.people.push(id);
  return id;
}
const homesOf = async (code: string) => need('home projects', await db.from('people_home_projects').select('project_id, starts_on, people!inner(code)').eq('people.code', code).order('starts_on')).map((h) => [h.project_id, h.starts_on]);

test.afterEach(async () => {
  const take = (key: keyof typeof made) => made[key].splice(0);
  const [projects, people, classes, assets, prefixes] = (['projects', 'people', 'classes', 'assets', 'prefixes'] as const).map(take);
  for (const prefix of prefixes) people.push(...need('imported people', await db.from('people').select('id').eq('org_id', ORG_ID).like('code', `${prefix}-%`)).map((p) => p.id as string));
  const ids = (list: string[]) => list.map((id) => `'${id}'`).join(', ');
  // The history of a home project and of a cost is never removed through the app.
  if (people.length > 0) sqlAsOwner(`delete from public.people_home_projects where worker_id in (${ids(people)});`);
  if (assets.length > 0) sqlAsOwner(`delete from public.equipment_home_projects where asset_id in (${ids(assets)}); delete from public.equipment_monthly_costs where asset_id in (${ids(assets)});`);
  await cleanupAll(db, [
    ['labour_cost_rates', 'worker_id', people], ['people', 'id', [...new Set(people)]], ['labour_cost_classes', 'id', classes],
    ['equipment_assets', 'id', assets], ['projects', 'id', projects],
  ]);
});

/** Five rows: three that save, one with an unknown project, and one that starts before the current home project. */
async function peopleFile(rows: string[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('People');
  ws.addRow(['Employee code', 'Display name', 'Job title', 'Home project', 'Home project start']);
  rows.forEach((row) => ws.addRow(row));
  return Buffer.from((await wb.xlsx.writeBuffer()) as ArrayBuffer);
}
async function uploadPeople(page: Page, buffer: Buffer): Promise<Locator> {
  await page.goto('/people');
  await page.getByRole('button', { name: 'Import people', exact: true }).click();
  await page.getByRole('region', { name: 'Import people' }).getByRole('button', { name: 'Import people', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/choose an \.xlsx file/i).setInputFiles({ name: 'people.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  return dialog;
}
/** A figure with a currency, in any of the ways the app writes one. */
const noAmount = async (page: Page) => expect(page.locator('body')).not.toContainText(/(Rp|IDR|USD|\$)\s?\d|\d\s?(Rp|IDR|USD)|9,?876,?543/);
const chooseProject = (dialog: Locator, page: Page, name: string) => pickComboboxOption(dialog, page, /New home project/, exactly(name), name);

test('JOB-DP-2 an HR Officer gives a person a home project and imports a file, and sees no amount anywhere (REQ-07, REQ-09, INV-4)', async ({ page }) => {
  const run = runId('dps');
  made.prefixes.push(run);
  const officer = await roleJobUser(db, 'hr_officer', runId('dps-hr'));
  try {
    const south = await project(`${run} South Warehouse`);
    const east = await project(`${run} East Plant`);
    const ayu = await person(`${run}-1`, `${run} Ayu`);
    await person(`${run}-2`, `${run} Budi`);
    // A rate exists, so an amount that leaks would be seen.
    const costClass = need('cost class', await db.from('labour_cost_classes').insert({ ...org, code: run.replace(/-/g, '_'), name: `${run} class` }).select('id').single()).id as string;
    made.classes.push(costClass);
    ok('monthly rate', await db.from('labour_cost_rates').insert({ ...org, subject_kind: 'person', worker_id: ayu, class_id: costClass, basis: 'monthly', amount: 9_876_543, effective_from: '2026-01-01' }));

    await officer.signIn(page);
    const section = page.getByRole('region', { name: 'Home project' });
    await test.step('the person has no home project; the HR Officer sets the first one', async () => {
      await page.goto(`/people/${ayu}`);
      await expect(section.getByText('No home project yet')).toBeVisible({ timeout: 30_000 });
      await section.getByRole('button', { name: 'Set project' }).click();
      const dialog = page.getByRole('dialog', { name: 'Set home project' });
      await chooseProject(dialog, page, south.name);
      await dialog.getByLabel(/Starts on/).fill('1 Jul 2026');
      await dialog.getByLabel(/Starts on/).blur();
      await expect(dialog.getByText('Days already calculated change')).toBeVisible();
      await dialog.getByRole('button', { name: 'Save home project' }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(section.getByRole('row', { name: exactly(south.name) })).toContainText('Now');
      await noAmount(page);
    });
    await shotBoth(page, 'setup-01');

    await test.step('a start that is not after the current one is refused, and the first allowed date is one tap', async () => {
      await section.getByRole('button', { name: 'Move' }).click();
      const dialog = page.getByRole('dialog', { name: 'Move home project' });
      await chooseProject(dialog, page, east.name);
      await dialog.getByLabel(/Starts on/).fill('1 Jul 2026');
      await dialog.getByLabel(/Starts on/).blur();
      await expect(dialog.getByRole('alert')).toContainText('Earliest 2 Jul');
      await dialog.getByRole('button', { name: /^Use 2 Jul/ }).click();
      await dialog.getByRole('button', { name: 'Save move' }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(section.getByRole('row', { name: exactly(south.name) })).toContainText('1 Jul');
      await expect(section.getByRole('row', { name: exactly(east.name) })).toContainText('Now');
    });
    await shotBoth(page, 'setup-02');

    const rows = [
      [`${run}-1`, `${run} Ayu`, 'Foreman', south.code, '2026-12-01'],
      [`${run}-2`, `${run} Budi`, '', east.code, '2026-08-01'],
      [`${run}-3`, `${run} Citra`, 'Welder', south.code, '2026-08-01'],
      [`${run}-4`, `${run} Dewi`, '', 'NO-SUCH-PROJECT', '2026-08-01'],
      [`${run}-1`, `${run} Ayu`, 'Foreman', south.code, '2026-07-02'],
    ];
    await test.step('the import says what happens to each row and refuses two', async () => {
      const dialog = await uploadPeople(page, await peopleFile(rows));
      await dialog.getByRole('button', { name: 'Next' }).click();
      await expect(dialog.getByRole('button', { name: 'Save 3 rows' })).toBeEnabled({ timeout: 30_000 });
      await expect(dialog.getByText(`${east.name} pays until 30 Nov`)).toBeVisible();
      await expect(dialog.getByText('Project not found')).toBeVisible();
      await expect(dialog.getByText('Start must be 3 Jul')).toBeVisible();
      await noAmount(page);
      await dialog.getByRole('button', { name: 'Save 3 rows' }).click();
      const result = dialog.getByTestId('import-server-result');
      await expect(result).toBeVisible({ timeout: 30_000 });
      await expect(result.locator('dd')).toHaveText(['2', '1', '0', '2']);
      await dialog.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('row', { name: exactly(`${run} Citra`) })).toBeVisible({ timeout: 20_000 });
      await expect(page.getByRole('row', { name: exactly(`${run} Dewi`) })).toHaveCount(0);
      await noAmount(page);
    });
    await shotBoth(page, 'setup-03');
    expect(await homesOf(`${run}-1`)).toEqual([[south.id, '2026-07-01'], [east.id, '2026-07-02'], [south.id, '2026-12-01']]);
    expect(await homesOf(`${run}-2`)).toEqual([[east.id, '2026-08-01']]);
    expect(await homesOf(`${run}-3`)).toEqual([[south.id, '2026-08-01']]);

    await test.step('the same file again changes nothing that is saved', async () => {
      const dialog = await uploadPeople(page, await peopleFile(rows.slice(0, 3)));
      await dialog.getByRole('button', { name: 'Next' }).click();
      await expect(dialog.getByText('No row is new or changed.')).toBeVisible({ timeout: 30_000 });
    });
    await shotBoth(page, 'setup-04');
  } finally { await officer.cleanup(); }
});

test('JOB-DP-3 a Project Manager imports the same people file: people fields work and the home project columns are not offered (REQ-09)', async ({ page }) => {
  const run = runId('dpm');
  made.prefixes.push(run);
  const manager = await roleJobUser(db, 'project_manager', runId('dpm-pm'), 'Project Manager');
  try {
    const south = await project(`${run} South Warehouse`);
    await person(`${run}-1`, `${run} Ayu`);
    await manager.signIn(page);
    const dialog = await uploadPeople(page, await peopleFile([
      [`${run}-1`, `${run} Ayu Lestari`, 'Foreman', south.code, '2026-12-01'],
      [`${run}-2`, `${run} Budi`, 'Welder', south.code, '2026-12-01'],
    ]));
    await expect(dialog.getByRole('button', { name: 'Next' })).toBeVisible({ timeout: 20_000 });
    await expect(dialog.getByRole('combobox', { name: /Display name/ })).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: /Home project/ })).toHaveCount(0);
    await dialog.getByRole('button', { name: 'Next' }).click();
    await dialog.getByRole('button', { name: 'Add 1 and update 1' }).click({ timeout: 30_000 });
    await expect(dialog.getByTestId('import-result-summary')).toContainText('1 created, 1 updated', { timeout: 20_000 });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(page.getByRole('row', { name: exactly(`${run} Ayu Lestari`) })).toBeVisible({ timeout: 20_000 });
    expect(await homesOf(`${run}-1`)).toEqual([]);
    await page.getByRole('link', { name: `${run} Ayu Lestari` }).click();
    await expect(page.getByRole('heading', { name: `${run} Ayu Lestari` })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('docs-card').or(page.getByRole('heading', { name: /documents/i })).first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole('region', { name: 'Home project' })).toHaveCount(0);
  } finally { await manager.cleanup(); }
});

test('JOB-DP-4 an Equipment Manager enters the monthly cost of an owned machine and moves it from 1 November (REQ-05, REQ-08)', async ({ page }) => {
  const run = runId('dpe');
  const manager = await roleJobUser(db, 'equipment_manager', runId('dpe-em'));
  // The next 1 November, so the move is always one that has not started.
  const [year, month] = (await orgDay()).split('-').map(Number);
  const november = `1 Nov ${year + (month >= 11 ? 1 : 0)}`;
  try {
    const south = await project(`${run} South Warehouse`);
    const east = await project(`${run} East Plant`);
    const asset = need('machine', await db.from('equipment_assets').insert({ ...org, code: run, name: `${run} Excavator`, default_unit: 'hours', ownership: 'owned' }).select('id').single()).id as string;
    made.assets.push(asset);
    ok('home project', await db.from('equipment_home_projects').insert({ ...org, asset_id: asset, project_id: south.id, starts_on: '2026-07-01' }));

    await manager.signIn(page);
    await page.goto(`/equipment/assets/${asset}`);
    const cost = page.getByRole('region', { name: 'Monthly cost' });
    await test.step('the first monthly cost', async () => {
      await expect(cost.getByText('No monthly cost yet')).toBeVisible({ timeout: 30_000 });
      await cost.getByRole('button', { name: 'New cost' }).click();
      const dialog = page.getByRole('dialog', { name: 'New monthly cost' });
      await dialog.getByLabel(/Amount per month/).fill('23760000');
      await dialog.getByLabel(/Starts on/).fill('1 Jul 2026');
      await dialog.getByLabel(/Starts on/).blur();
      await dialog.getByRole('button', { name: 'Save cost' }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(cost).toContainText(/23,760,000 per month/);
      await expect(cost).toContainText(/Each working day in .* carries 1\/\d+/, { timeout: 20_000 });
    });
    await shotBoth(page, 'setup-05');
    const home = page.getByRole('region', { name: 'Home project' });
    await test.step('the move from 1 November is a note on the record until then', async () => {
      await expect(home).toContainText(south.name);
      await home.getByRole('button', { name: 'Move' }).click();
      const dialog = page.getByRole('dialog', { name: 'Move home project' });
      await chooseProject(dialog, page, east.name);
      await dialog.getByLabel(/Starts on/).fill(november);
      await dialog.getByLabel(/Starts on/).blur();
      await expect(dialog).toContainText(new RegExp(`Days before 1 Nov.* stay charged to ${run} South Warehouse`));
      await dialog.getByRole('button', { name: 'Save move' }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(home.getByText(new RegExp(`Moves to ${run} East Plant from 1 Nov`))).toBeVisible();
      await expect(home.getByRole('row', { name: exactly(south.name) })).toContainText('Now');
    });
    await shotBoth(page, 'setup-06');
    await test.step('the planned move can be cancelled', async () => {
      await home.getByRole('button', { name: 'Cancel' }).click();
      await expect(home.getByText(/Moves to/)).toHaveCount(0, { timeout: 20_000 });
      expect(need('home projects', await db.from('equipment_home_projects').select('project_id').eq('asset_id', asset))).toEqual([{ project_id: south.id }]);
    });
    await shotBoth(page, 'setup-07');
    await test.step('the monthly cost can be ended and the end date appears in the history', async () => {
      await cost.getByRole('row', { name: /23,760,000/ }).getByRole('button', { name: 'End cost' }).click();
      const dialog = page.getByRole('dialog', { name: 'End monthly cost' });
      await dialog.getByLabel(/Last day/).fill('31 Dec 2026');
      await dialog.getByLabel(/Last day/).blur();
      await dialog.getByRole('button', { name: 'End cost' }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(cost.getByRole('row', { name: /23,760,000/ })).toContainText(/31 Dec/);
      expect(need('monthly cost', await db.from('equipment_monthly_costs').select('ends_on').eq('asset_id', asset))).toEqual([{ ends_on: '2026-12-31' }]);
    });
    await shotBoth(page, 'setup-08');
  } finally { await manager.cleanup(); }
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
