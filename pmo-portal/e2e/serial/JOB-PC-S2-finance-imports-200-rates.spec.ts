// @e2e-isolation: serial - turns the seed organisation's labour cost switch on (an org-global setting; the page lists rates only while it is on) and resets it in afterEach. Its people, class, rates and approved week carry a code of this run and are deleted there too.
/**
 * JOB-PC-S2 — Finance brings the cost rate of 200 people into PMO from one spreadsheet.
 * Goal oracle: Finance sees what happens to each row before anything is saved, the good rows are saved exactly as the file says, and
 * the refused rows come back in a file with the reason.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { signIn, waitForFonts } from '../helpers';
import { jobRoleUser } from '../support/jobRole';
import { sqlAsOwner } from '../support/jobFixtures';
import { inDays, need, ORG_ID, serviceClient } from '../support/jobJourney';
import { SEED_PROJECT_ID } from '../support/stockFixture';

test.setTimeout(240_000);
const PAGE = '/administration/labour-cost';
const db = serviceClient('JOB-PC-S2');
const must = need('JOB-PC-S2');
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const HEADER = ['Code', 'Rate per', 'Amount', 'Start date', 'Labour class', 'Overtime multiplier', 'Hours per day', 'Hours per month'];
const START = inDays(-10);
const LATER = inDays(20);

type Cell = string | number;
interface Person { id: string; code: string; name: string }
interface Saved { code: string; basis: string; amount: number; start: string; overtime: number; day: number; month: number }

let run = '';
let classId = '';
let className = '';
let removeLogin: (() => Promise<void>) | null = null;

test.beforeEach(async () => {
  must('labour switch', await db.from('labour_cost_settings').upsert({ org_id: ORG_ID, enabled: true }).select('org_id'));
  run = `S2${crypto.randomUUID().slice(0, 8)}`;
  className = `Crew ${run}`;
  classId = must('class', await db.from('labour_cost_classes').insert({ org_id: ORG_ID, code: run.toLowerCase(), name: className }).select('id').single()).id;
});

test.afterEach(async () => {
  const people = `(select id from public.people where org_id = '${ORG_ID}' and code like '${run}-%')`;
  const sheets = `(select t.id from public.timesheets t join public.people p on p.profile_id = t.user_id where p.id in ${people})`;
  sqlAsOwner(`
    delete from public.labour_cost_settings where org_id = '${ORG_ID}';
    delete from public.labour_cost_changes where worker_id in ${people};
    delete from public.labour_cost_rates where class_id = '${classId}' or worker_id in ${people};
    delete from public.labour_class_assignments where worker_id in ${people};
    delete from public.timesheet_entries where timesheet_id in ${sheets};
    delete from public.timesheets where id in ${sheets};
    delete from public.people where id in ${people};
    delete from public.labour_cost_classes where id = '${classId}';`);
  await removeLogin?.();
  removeLogin = null;
});

async function addPeople(count: number): Promise<Person[]> {
  const people = Array.from({ length: count }, (_, i) => {
    const no = String(i + 1).padStart(3, '0');
    return { id: crypto.randomUUID(), code: `${run}-${no}`, name: `Worker ${no} ${run}` };
  });
  must('people', await db.from('people').insert(people.map((p) => ({ ...p, org_id: ORG_ID, kind: 'own' }))).select('id'));
  return people;
}

const addRates = async (people: Person[], from: string) => must('rates', await db.from('labour_cost_rates').insert(people.map((p) => ({
  org_id: ORG_ID, subject_kind: 'person', worker_id: p.id, class_id: classId, basis: 'hourly', amount: 30_000, effective_from: from,
}))).select('id'));

/** The person has a login, a rate, and eight approved hours of yesterday: those hours already have a price. */
async function settleYesterday(person: Person) {
  const login = await jobRoleUser({ jobRole: 'engineer', displayName: person.name });
  removeLogin = login.cleanup;
  must('login of the person', await db.from('people').update({ profile_id: login.id }).eq('id', person.id).select('id'));
  await addRates([person], inDays(-100));
  const day = inDays(-1);
  const week = inDays(-1 - ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
  const sheet = crypto.randomUUID();
  sqlAsOwner(`
    insert into public.timesheets (id, org_id, user_id, week_start_date, status, submitted_at, approved_at)
      values ('${sheet}', '${ORG_ID}', '${login.id}', '${week}', 'Approved', now(), now());
    insert into public.timesheet_entries (org_id, timesheet_id, project_id, entry_date, hours)
      values ('${ORG_ID}', '${sheet}', '${SEED_PROJECT_ID}', '${day}', 8);`);
}

async function fileOf(rows: Cell[][]) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Rates');
  [HEADER, ...rows].forEach((r) => ws.addRow(r));
  return { name: 'rates.xlsx', mimeType: XLSX, buffer: Buffer.from(await wb.xlsx.writeBuffer() as ArrayBuffer) };
}

async function savedRates(): Promise<Saved[]> {
  const rows = must('saved rates', await db.from('labour_cost_rates')
    .select('basis, amount, effective_from, overtime_multiplier, day_hours, month_hours, worker:people(code)')
    .eq('class_id', classId).gte('effective_from', START)) as unknown as {
      basis: string; amount: number; effective_from: string; overtime_multiplier: number; day_hours: number; month_hours: number; worker: { code: string };
    }[];
  return sorted(rows.map((r) => ({
    code: r.worker.code, basis: r.basis, amount: Number(r.amount), start: r.effective_from,
    overtime: Number(r.overtime_multiplier), day: Number(r.day_hours), month: Number(r.month_hours),
  })));
}
const sorted = (rows: Saved[]) => [...rows].sort((a, b) => `${a.code} ${a.start}`.localeCompare(`${b.code} ${b.start}`));

/** Opens the import on the Labour cost page and chooses the file. Returns the window at its preview, with the check finished. */
async function preview(page: Page, rows: Cell[][]): Promise<Locator> {
  await page.getByRole('button', { name: 'Import rates' }).click();
  const wizard = page.getByRole('dialog');
  await wizard.getByLabel(/choose an \.xlsx file/i).setInputFiles(await fileOf(rows));
  await expect(count(wizard, 'All')).toHaveText(`All ${rows.length}`, { timeout: 30_000 });
  return wizard;
}
const count = (wizard: Locator, word: string) => wizard.getByRole('group', { name: 'Show rows' }).getByRole('button', { name: new RegExp(`^${word}`) });

test('JOB-PC-S2 Finance sees what happens to each row, saves the good rates and gets the refused rows back with their reasons', async ({ page }) => {
  const people = await addPeople(200);
  const [vendor, twice, basis, amount, start, noClass, wrongClass, overtime, dayHours, monthHours, settled, ...good] = people;
  const [raised, onStandards, twoDates] = good;
  sqlAsOwner(`update public.people set kind = 'vendor' where id = '${vendor.id}';`);
  await addRates([raised], inDays(-100));
  await settleYesterday(settled);
  // This person's class is in the people list, so the file leaves it out.
  must('class of the person', await db.from('labour_class_assignments').insert({ org_id: ORG_ID, worker_id: onStandards.id, class_id: classId, effective_from: inDays(-100) }).select('id'));

  const row = (code: string, change: Record<number, Cell> = {}): Cell[] => [code, 'hour', 35_000, START, className, 1.5, 7, 160].map((cell, at) => change[at] ?? cell);
  const unknownCode = `${run}-none`;
  const refused: { code: string; row: Cell[]; reason: string }[] = [
    { code: unknownCode, row: row(unknownCode), reason: `Code ${unknownCode} is not in the people list` },
    { code: vendor.code, row: row(vendor.code), reason: "This person works for a vendor. The vendor's bill is the cost" },
    { code: twice.code, row: row(twice.code), reason: 'Same person and date as row 5. Both rows are refused' },
    { code: twice.code, row: row(twice.code, { 2: 36_000 }), reason: 'Same person and date as row 4. Both rows are refused' },
    { code: basis.code, row: row(basis.code, { 1: 'week' }), reason: '"Rate per" must be hour, day or month' },
    { code: amount.code, row: row(amount.code, { 2: 0 }), reason: 'Amount is not valid' },
    { code: start.code, row: row(start.code, { 3: 'next month' }), reason: 'Start date is not valid' },
    { code: noClass.code, row: row(noClass.code, { 4: '' }), reason: 'Class is not in the file or the people list' },
    { code: wrongClass.code, row: row(wrongClass.code, { 4: `Nobody ${run}` }), reason: `Class "Nobody ${run}" does not exist` },
    { code: overtime.code, row: row(overtime.code, { 5: 6 }), reason: 'Overtime multiplier must be from 1 to 5, with at most 2 decimals' },
    { code: dayHours.code, row: row(dayHours.code, { 6: 25 }), reason: 'Hours per day must be from 1 to 24, with at most 2 decimals' },
    { code: monthHours.code, row: row(monthHours.code, { 7: 745 }), reason: 'Hours per month must be from 1 to 744, with at most 2 decimals' },
    { code: settled.code, row: row(settled.code), reason: 'already have a price. Earliest' },
  ];
  const valid = [
    row(raised.code, { 2: 34_000 }),
    row(onStandards.code, { 4: '', 5: '', 6: '', 7: '' }),
    row(twoDates.code), row(twoDates.code, { 2: 37_000, 3: LATER }),
    ...good.slice(3).map((p, i) => row(p.code, { 1: ['hour', 'day', 'month'][i % 3], 2: [35_000, 280_000.5, 6_000_000][i % 3] })),
  ];
  const rows = [...refused.map((r) => r.row), ...valid];

  await signIn(page, 'finance@acme.test');
  await page.goto(PAGE);
  const wizard = await preview(page, rows);

  // Nothing is saved yet. The counts say what will happen, and a count filters the table.
  await expect(wizard).toContainText('Nothing is saved yet');
  await expect(count(wizard, 'Refused')).toHaveText(`Refused ${refused.length}`);
  const table = wizard.getByRole('table');
  // The reason keeps room for its sentence, and stands inside the window.
  const reasons = table.getByRole('columnheader', { name: /What happens/ });
  await waitForFonts(page);
  await expect(reasons).toBeInViewport({ ratio: 1 });
  await expect.poll(async () => (await reasons.boundingBox())!.width).toBeGreaterThanOrEqual(260);
  await wizard.getByRole('combobox', { name: 'Rows per page' }).selectOption('25');
  await count(wizard, 'Refused').click();
  await expect(table.locator('tbody').getByRole('row')).toHaveCount(refused.length);
  for (const [i, r] of refused.entries()) {
    const line = table.locator('tbody').getByRole('row').nth(i);
    await expect(line.getByRole('cell').first()).toHaveText(String(i + 2));
    await expect(line).toContainText(r.code);
    await expect(line).toContainText(r.reason);
  }
  await count(wizard, 'Changed').click();
  await expect(table.getByRole('row').filter({ hasText: raised.name })).toContainText(/30,000 per hour ends/);
  expect(await savedRates()).toEqual([]);

  await wizard.getByRole('button', { name: `Save ${valid.length} rates`, exact: true }).click();
  await expect(wizard.getByTestId('import-server-result')).toBeVisible({ timeout: 60_000 });
  await expect(wizard.getByTestId('import-server-result')).toContainText(`Refused${refused.length}`);

  // Every valid row is saved as the file says, an empty cell as its standard value, and nothing else.
  const BASIS: Record<string, string> = { hour: 'hourly', day: 'daily', month: 'monthly' };
  expect(await savedRates()).toEqual(sorted(valid.map(([code, per, value, from, , extra, day, month]) => ({
    code: String(code), basis: BASIS[per], amount: Number(value), start: String(from), overtime: Number(extra || 1), day: Number(day || 8), month: Number(month || 173),
  }))));

  const download = page.waitForEvent('download');
  await wizard.getByRole('button', { name: /^download .*refused rows$/i }).click();
  const back = new ExcelJS.Workbook();
  await back.xlsx.readFile(await (await download).path());
  const [head, ...lines] = back.worksheets[0].getSheetValues().slice(1).map((r) => (r as unknown[]).slice(1).map((c) => String(c ?? '')));
  const at = (name: string) => { const i = head.indexOf(name); expect(i, name).toBeGreaterThan(-1); return i; };
  expect(lines).toHaveLength(refused.length);
  for (const [i, r] of refused.entries()) {
    const line = lines.find((l) => l[at('Row in your file')] === String(i + 2))!;
    expect(line[at('Code')]).toBe(r.code);
    expect(line[at('Why not imported')]).toContain(r.reason);
  }
  await wizard.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(wizard).toBeHidden();

  // The same file again changes nothing, and says so.
  const again = await preview(page, rows);
  await expect(count(again, 'Unchanged')).toHaveText(`Unchanged ${valid.length}`);
  await expect(again.getByRole('button', { name: /^Save/ })).toBeDisabled();
});

test('JOB-PC-S2 closing the window at the preview saves no rate', async ({ page }) => {
  const people = await addPeople(3);
  await signIn(page, 'finance@acme.test');
  await page.goto(PAGE);
  const wizard = await preview(page, people.map((p) => [p.code, 'hour', 35_000, START, className, '', '', '']));
  await expect(wizard.getByRole('button', { name: 'Save 3 rates', exact: true })).toBeEnabled();
  await wizard.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(await savedRates()).toEqual([]);
});

test('JOB-PC-S2 a save that loses the connection continues and saves every rate once', async ({ page }) => {
  const people = await addPeople(120);
  await signIn(page, 'finance@acme.test');
  await page.goto(PAGE);
  const wizard = await preview(page, people.map((p) => [p.code, 'hour', 35_000, START, className, '', '', '']));

  // The first save call arrives. The second is saved by the server, but its answer is lost: the hardest case to continue from.
  let saves = 0;
  await page.route('**/rest/v1/rpc/labour_rate_import', async (route) => {
    if (!(route.request().postDataJSON() as { p_save: boolean }).p_save || ++saves !== 2) return route.continue();
    await route.fetch();
    return route.abort('connectionreset');
  });
  await wizard.getByRole('button', { name: 'Save 120 rates', exact: true }).click();
  await expect(wizard.getByRole('alert')).toContainText('100 of 120 rows saved', { timeout: 60_000 });
  await expect(wizard.getByRole('alert')).toContainText('The connection was lost');

  await wizard.getByRole('button', { name: 'Continue the import' }).click();
  await expect(wizard.getByTestId('import-server-result')).toContainText('New rates saved120', { timeout: 60_000 });
  const saved = await savedRates();
  expect(saved.map((r) => r.code)).toEqual(people.map((p) => p.code));
});

test('JOB-PC-S2 an Executive reads the rates and sees no import', async ({ page }) => {
  await signIn(page, 'exec@acme.test');
  await page.goto(PAGE);
  await expect(page.getByRole('heading', { name: 'Labour cost', level: 1 })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('button', { name: 'Import rates' })).toHaveCount(0);
});
