// @e2e-isolation: serial — reads and writes the working week, the fuel method, the fuel prices and the cost groups of the whole organisation, and puts each of them back in finally. The records of each run are its own.
/**
 * JOB-DP — what each role sets up is read back from the daily profit page (REQ-05 to REQ-08, REQ-15, REQ-22, REQ-24, REQ-26, REQ-38,
 * INV-2, INV-4). July 2026 has 23 working days, so a monthly cost of 2,300 is 100 each working day. Every name and amount is made up.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';
import { exactly, pickComboboxOption, waitForFonts } from '../helpers';
import { withOwnSettings } from '../support/dailyProfitSettings';
import { FINANCE_ID, ORG_ID, PM_ID, cleanupAll, need, ok, ownProject, runId, serviceClient, sqlAsOwner } from '../support/jobFixtures';
import { jobRoleUser } from '../support/jobRole';
import { orgDay } from '../support/orgDay';

test.setTimeout(90_000);
const db = serviceClient('JOB-DP setup read back');
const org = { org_id: ORG_ID };
const DAY = '2026-07-14';
const PHONE = { width: 390, height: 844 };
const made = { projects: [] as string[], assets: [] as string[], people: [] as string[], vendors: [] as string[], purchases: [] as string[] };
type Login = Awaited<ReturnType<typeof jobRoleUser>>;

async function login(jobRole: string, role: string, locale: 'en' | 'id' = 'en'): Promise<Login> {
  const user = await jobRoleUser({ service: db, jobRole, role, run: runId(`dpr-${jobRole.slice(0, 4).replace('_', '')}`) });
  if (locale === 'id') ok('language', await db.from('profiles').update({ locale: 'id' }).eq('id', user.id));
  // The machine rights belong to a Project Manager without a job role, and to the Equipment Manager.
  if (jobRole === 'project_manager') ok('no job role', await db.from('profiles').update({ built_in_role: null }).eq('id', user.id));
  return user;
}
async function project(name: string, managerId?: string) {
  const id = await ownProject(db, name, managerId);
  made.projects.push(id);
  return { id, name };
}
async function machine(run: string, ownership: 'owned' | 'rented', homeProject?: string) {
  const id = need('machine', await db.from('equipment_assets').insert({ ...org, code: run, name: `${run} Excavator`, default_unit: 'hours', ownership }).select('id').single()).id as string;
  made.assets.push(id);
  if (homeProject) ok('home project', await db.from('equipment_home_projects').insert({ ...org, asset_id: id, project_id: homeProject, starts_on: '2026-07-01' }));
  return id;
}
const usage = async (assetId: string, projectId: string, more: object = {}) => ok('field record', await db.from('equipment_usage_entries').insert({
  ...org, asset_id: assetId, project_id: projectId, work_date: DAY, quantity: 8, unit: 'hours', status: 'Approved', author_id: PM_ID, approver_id: FINANCE_ID, approved_at: new Date().toISOString(), ...more }));

/** The drawer of one day on the daily profit page, opened by its address: what every set-up is for. */
async function dayOf(page: Page, projectId: string, day = DAY): Promise<Locator> {
  await page.goto(`/daily-profit?project=${projectId}&from=2026-07-01&to=2026-07-31&day=${day}`);
  const panel = page.getByRole('dialog');
  await expect(panel.getByTestId('daily-profit-day-groups')).toBeVisible({ timeout: 30_000 });
  return panel;
}
const group = (panel: Locator, key: string) => panel.getByTestId(`daily-profit-group-${key}`);
const setDate = async (field: Locator, day: string) => { await field.fill(day); await field.blur(); };
/** A control that a finger can hit, and a page that does not scroll sideways (390 px). */
async function fitsPhone(page: Page, target: Locator) {
  await waitForFonts(page);
  expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}

test.afterEach(async () => {
  const take = (key: keyof typeof made) => made[key].splice(0);
  const [projects, assets, people, vendors, purchases] = (['projects', 'assets', 'people', 'vendors', 'purchases'] as const).map(take);
  const ids = (list: string[]) => list.map((id) => `'${id}'`).join(', ');
  // The app never removes the history of a home project, a cost, rental terms or a bill.
  if (people.length > 0) sqlAsOwner(`delete from public.people_home_projects where worker_id in (${ids(people)});`);
  if (purchases.length > 0) sqlAsOwner(`delete from public.dp_bill_covers where invoice_id in (select id from public.procurement_invoices where procurement_id in (${ids(purchases)}));
    delete from public.procurement_invoices where procurement_id in (${ids(purchases)}); delete from public.procurements where id in (${ids(purchases)});`);
  if (assets.length > 0) sqlAsOwner(['equipment_usage_entries', 'equipment_home_projects', 'equipment_monthly_costs', 'equipment_rental_terms'].map((table) => `delete from public.${table} where asset_id in (${ids(assets)});`).join(' '));
  await cleanupAll(db, [['people', 'id', people], ['equipment_assets', 'id', assets], ['companies', 'id', vendors], ['projects', 'id', projects]]);
});

test('JOB-DP-5 a Finance Officer prices fuel per litre from the Administration menu, and the day carries litres times the price (REQ-22, REQ-24)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const run = runId('dpf');
  const finance = await login('finance_officer', 'Finance');
  try {
    await withOwnSettings(db, async () => {
      const south = await project(`${run} South Warehouse`);
      await usage(await machine(run, 'owned'), south.id, { fuel_litres: 20 });
      await finance.signIn(page);
      await page.goto('/administration');
      await page.getByRole('link', { name: 'Fuel price', exact: true }).first().click();
      const fuel = page.locator('#daily-profit-fuel-cost');
      await fuel.getByRole('radio', { name: 'The price per litre you enter' }).click({ timeout: 30_000 });
      await expect(fuel.getByText('No price yet. Fuel has no cost until you add one.')).toBeVisible();

      await test.step('without a price the day says so', async () => {
        await expect(group(await dayOf(page, south.id), 'fuel')).toContainText('without a price');
        await page.goto('/administration/fuel-price');
      });
      await shotBoth(page, 'setup-read-back-01');
      await test.step('the price of the day', async () => {
        await fuel.getByRole('button', { name: 'New price' }).click();
        const form = page.getByRole('dialog');
        await setDate(form.getByLabel('Applies from'), '2026-07-01');
        await form.getByLabel('Price per litre').fill('1.25');
        await form.getByRole('button', { name: 'Save price' }).click();
        await expect(form).toHaveCount(0);
        await expect(fuel.getByText(/Used for 1 day/)).toBeVisible();
        await expect(group(await dayOf(page, south.id), 'fuel')).toContainText('25');
      });
      await shotBoth(page, 'setup-read-back-02');
      await test.step('an archived price leaves the day without a price, and focus goes to the next action', async () => {
        await page.goto('/administration/fuel-price');
        await fuel.getByRole('button', { name: /^Archive the price from/ }).click();
        await page.getByRole('dialog').getByRole('button', { name: 'Archive', exact: true }).click();
        await expect(fuel.getByRole('button', { name: 'New price' })).toBeFocused();
        await expect(group(await dayOf(page, south.id), 'fuel')).toContainText('without a price');
      });
      await shotBoth(page, 'setup-read-back-03');
    });
  } finally { await finance.removeLogin(); }
});

test('JOB-DP-6 a Project Manager moves a machine in the past on a phone in Indonesian, and its days change project (REQ-07, REQ-08, INV-2)', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const run = runId('dpp');
  const manager = await login('project_manager', 'Project Manager', 'id');
  try {
    await withOwnSettings(db, async () => {
      const south = await project(`${run} South Warehouse`, manager.id);
      const east = await project(`${run} East Plant`, manager.id);
      const asset = await machine(run, 'owned', south.id);
      ok('monthly cost', await db.from('equipment_monthly_costs').insert({ ...org, asset_id: asset, starts_on: '2026-07-01', amount: 2_300, currency: 'USD' }));
      await manager.signIn(page);
      await expect(group(await dayOf(page, south.id), 'machines_monthly')).toContainText('100');

      await page.goto(`/equipment/assets/${asset}`);
      const home = page.getByRole('region', { name: 'Proyek penempatan' });
      const move = home.getByRole('button', { name: 'Pindahkan', exact: true });
      await expect(home).toContainText(south.name, { timeout: 30_000 });
      await fitsPhone(page, move);
      await move.click();
      const dialog = page.getByRole('dialog', { name: 'Pindahkan proyek penempatan' });
      await pickComboboxOption(dialog, page, /Proyek penempatan baru/, exactly(east.name), east.name);
      await setDate(dialog.getByLabel(/Mulai berlaku/), '2026-07-13');
      await expect(dialog.getByText('Hari yang sudah dihitung berubah')).toBeVisible();
      await dialog.getByRole('button', { name: 'Simpan perpindahan' }).click();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(move).toBeFocused();
      await expect(home).toContainText(east.name);

      await expect(group(await dayOf(page, east.id), 'machines_monthly')).toContainText('100');
      await expect(group(await dayOf(page, south.id), 'machines_monthly')).not.toContainText('100');
      await expect(group(await dayOf(page, south.id, '2026-07-10'), 'machines_monthly')).toContainText('100');
    });
  } finally { await manager.removeLogin(); }
});

test('JOB-DP-7 an HR Officer plans and cancels a move on a phone in Indonesian, and the move of another person in between is named (REQ-07, INV-4)', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const run = runId('dph');
  const officer = await login('hr_officer', 'Engineer', 'id');
  try {
    const south = await project(`${run} South Warehouse`);
    const east = await project(`${run} East Plant`);
    const worker = need('person', await db.from('people').insert({ ...org, kind: 'own', code: run, name: `${run} Ayu` }).select('id').single()).id as string;
    made.people.push(worker);
    ok('home project', await db.from('people_home_projects').insert({ ...org, worker_id: worker, project_id: south.id, starts_on: '2026-07-01' }));
    const planned = await orgDay(30);
    const homes = async () => need('homes', await db.from('people_home_projects').select('project_id, starts_on').eq('worker_id', worker).order('starts_on')).map((h) => [h.project_id, h.starts_on]);

    await officer.signIn(page);
    await page.goto(`/people/${worker}`);
    const home = page.getByRole('region', { name: 'Proyek penempatan' });
    const move = page.getByTestId('mobile-decision-bar').getByRole('button', { name: 'Pindahkan' });
    await expect(home).toContainText(south.name, { timeout: 30_000 });
    await fitsPhone(page, move);
    const openMove = async () => {
      await move.click();
      const dialog = page.getByRole('dialog', { name: 'Pindahkan proyek penempatan' });
      await pickComboboxOption(dialog, page, /Proyek penempatan baru/, exactly(east.name), east.name);
      await setDate(dialog.getByLabel(/Mulai berlaku/), planned);
      return dialog;
    };
    await test.step('a planned move is a note, and its cancel gives the focus back to the move', async () => {
      const dialog = await openMove();
      await dialog.getByRole('button', { name: 'Simpan perpindahan' }).dblclick();
      await expect(dialog).toBeHidden({ timeout: 20_000 });
      await expect(home.getByText(new RegExp(`Pindah ke ${run} East Plant mulai`))).toBeVisible();
      expect(await homes()).toEqual([[south.id, '2026-07-01'], [east.id, planned]]);
      await expect(move).toBeFocused();
      await home.getByRole('button', { name: 'Batalkan' }).click();
      await expect(home.getByText(/Pindah ke/)).toHaveCount(0);
      await expect(move).toBeFocused();
      expect(await homes()).toEqual([[south.id, '2026-07-01']]);
    });
    await shotBoth(page, 'setup-read-back-04');
    await test.step('a save without a connection says so at once, keeps the form, and is not sent later', async () => {
      const dialog = await openMove();
      await page.context().setOffline(true);
      await dialog.getByRole('button', { name: 'Simpan perpindahan' }).click();
      await expect(dialog.getByTestId('entity-modal-save-error')).toContainText('Isian Anda masih ada');
      await page.context().setOffline(false);
      await dialog.getByRole('button', { name: 'Batal', exact: true }).click();
      await page.getByRole('button', { name: 'Buang', exact: true }).click();
      await expect(dialog).toBeHidden();
      await page.reload();
      await expect(home).toContainText(south.name, { timeout: 30_000 });
      expect(await homes()).toEqual([[south.id, '2026-07-01']]);
    });
    await shotBoth(page, 'setup-read-back-05');
    await test.step('a save on a form that is no longer up to date changes nothing and says why', async () => {
      const dialog = await openMove();
      ok('move of another person', await db.from('people_home_projects').insert({ ...org, worker_id: worker, project_id: south.id, starts_on: planned }));
      await dialog.getByRole('button', { name: 'Simpan perpindahan' }).click();
      await expect(dialog.getByTestId('entity-modal-save-error')).toContainText('Tanggal mulai harus');
      await expect(dialog.getByText(new RegExp(`Perpindahan ke ${run} South Warehouse direncanakan mulai`))).toBeVisible();
      expect(await homes()).toEqual([[south.id, '2026-07-01'], [south.id, planned]]);
    });
    await shotBoth(page, 'setup-read-back-06');
  } finally { await officer.removeLogin(); }
});

test('JOB-DP-8 a Finance Officer states the days of a rental bill, and the bill replaces the estimate of those days (REQ-26)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const run = runId('dpb');
  const finance = await login('finance_officer', 'Finance');
  try {
    await withOwnSettings(db, async () => {
      const south = await project(`${run} South Warehouse`);
      const vendor = need('vendor', await db.from('companies').insert({ ...org, name: `${run} Rentals`, type: 'Vendor' }).select('id').single()).id as string;
      made.vendors.push(vendor);
      const asset = await machine(run, 'rented', south.id);
      ok('rental terms', await db.from('equipment_rental_terms').insert({ ...org, asset_id: asset, vendor_id: vendor, rate: 50, basis: 'day', currency: 'USD', rented_from: '2026-07-01' }));
      await usage(asset, south.id);
      const type = need('rental type', await db.from('purchase_types').select('id').eq('org_id', ORG_ID).eq('is_rental', true).limit(1).single()).id as string;
      const purchase = need('purchase', await db.from('procurements').insert({ ...org, project_id: south.id, title: `${run} rental`, status: 'Vendor Invoiced', currency: 'USD', requested_by_id: PM_ID, approved_by_id: FINANCE_ID, purchase_type_id: type, rental_from: '2026-07-13', rental_to: '2026-07-17' }).select('id').single()).id as string;
      made.purchases.push(purchase);
      ok('bill', await db.from('procurement_invoices').insert({ ...org, procurement_id: purchase, status: 'Received', invoice_date: '2026-07-31', vi_number: `${run}-VI`, amount: 300, currency: 'USD', tax_treatment: 'exclusive', tax_amount: 0 }));

      await finance.signIn(page);
      await expect(group(await dayOf(page, south.id), 'machines_day_hour')).toContainText('50');
      await expect(group(await dayOf(page, south.id), 'machines_day_hour')).toContainText(/estimate/i);

      await page.goto(`/procurement/${purchase}/files`);
      const days = page.getByTestId('bill-cover-section');
      await days.getByRole('button', { name: /^Enter days/ }).click({ timeout: 30_000 });
      const form = page.getByRole('dialog', { name: 'Days of this bill' });
      await pickComboboxOption(form, page, /Machine/, exactly(`${run} Excavator`), run);
      await form.getByRole('button', { name: 'Save days' }).click();
      await expect(form).toBeHidden({ timeout: 20_000 });
      await expect(days.getByRole('row', { name: exactly(`${run} Excavator`) })).toContainText('5 days');

      const bills = group(await dayOf(page, south.id), 'machines_day_hour');
      await expect(bills).toContainText('300');
      await expect(bills).not.toContainText(/estimate/i);
    });
  } finally { await finance.removeLogin(); }
});

test('JOB-DP-9 the Administrator names a cost group and adds a working weekday, and the Executive reads both and can change nothing (REQ-10, REQ-38, INV-2)', async ({ page }) => {
  await page.setViewportSize(PHONE);
  const run = runId('dpx');
  const admin = await login('administrator', 'Admin');
  const executive = await login('executive', 'Executive');
  try {
    await withOwnSettings(db, async () => {
      const south = await project(`${run} South Warehouse`);
      const asset = await machine(run, 'owned', south.id);
      ok('monthly cost', await db.from('equipment_monthly_costs').insert({ ...org, asset_id: asset, starts_on: '2026-07-01', amount: 2_700, currency: 'USD' }));
      await admin.signIn(page);
      await page.goto('/administration/projects#projects-site');
      await page.locator('#non-working-dates').getByRole('button', { name: 'Sat', exact: true }).click({ timeout: 30_000 });
      await page.getByTestId('cost-group-machines_monthly').getByRole('textbox').fill(`Plant ${run}`);
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('button', { name: 'Reset', exact: true })).toHaveCount(0);

      // July 2026 has 27 days from Monday to Saturday: 2,700 is 100 each.
      await executive.signIn(page);
      const row = group(await dayOf(page, south.id, '2026-07-11'), 'machines_monthly');
      await expect(row).toContainText(`Plant ${run}`);
      await expect(row).toContainText('100');
      await page.goto(`/equipment/assets/${asset}`);
      await expect(page.getByRole('region', { name: 'Home project' })).toContainText(south.name, { timeout: 30_000 });
      await expect(page.getByRole('region', { name: 'Home project' }).getByRole('button', { name: 'Move' })).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Monthly cost' }).getByRole('button', { name: 'New cost' })).toHaveCount(0);
    });
  } finally { await admin.removeLogin(); await executive.removeLogin(); }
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
