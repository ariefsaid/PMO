// @e2e-isolation: self-isolated — a throwaway organisation of its own (setting, project, work order, site location, item, stock, reports, the people of each role); the whole organisation is removed in finally.
// Scope 3.2.20 / 3.2.21 on screen as the job roles. An Administrator has the daily report post material to stock. The quantity surveyor reports consumables,
// the site supervisor validates: stock is issued from the work order's site location. A correction reverses that issue and posts again. A report that
// uses more than is in stock is still validated, and the shortfall is flagged on the report.
import { test, expect, type Page } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { scopeOrg, type ScopeActor } from './support/scopeOrg';
import { clientFor, orgProject, receive, stockItem, warehouse } from './support/scopeStock';

test.setTimeout(300_000);

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

async function setup(run: string, onHand: string) {
  const svc = serviceClient('JOB-SC-3.2.20');
  const org = await scopeOrg(svc, run);
  const admin = await org.user('administrator');
  const qs = await org.user('quantity_surveyor');
  const supervisor = await org.user('site_supervisor');
  const adminDb = await clientFor(admin);
  const fx = await orgProject(svc, org.id, run, ['Pipe run']);
  const wo = fx.workOrders[0];
  const site = await warehouse(svc, org.id, `S${run.slice(-5)}`, 'site', fx.projectId);
  const item = await stockItem(svc, org.id, `ITM${run.slice(-6)}`, `Weld rods ${run}`);
  await receive(adminDb, site.id, item.id, onHand);
  // What an Administrator sets: reports post material to stock, and this work order's site location is the site store.
  const on = await adminDb.rpc('set_dsr_stock_issue', { p_on: true, p_items: 'all' });
  if (on.error) throw new Error('dsr setting: ' + on.error.message);
  const loc = await adminDb.rpc('set_work_order_site_location', { p_work_order_id: wo.id, p_warehouse_id: site.id });
  if (loc.error) throw new Error('site location: ' + loc.error.message);
  return { svc, org, qs, supervisor, fx, wo, site, item };
}

/** The quantity surveyor starts today's report on the work order, adds the consumable and a paper photo, and submits it. */
async function fileReport(page: Page, qs: ScopeActor, run: string, wo: { title: string; number: string }, itemLabel: string, quantity: string) {
  await qs.signIn(page);
  await page.goto('/site-reports');
  await page.getByRole('button', { name: 'New report' }).first().click();
  await page.getByLabel('Project').selectOption({ label: `${run} project` });
  await page.getByRole('combobox', { name: 'Work order' }).selectOption({ label: `${wo.number} · ${wo.title}` });
  await page.getByRole('button', { name: 'Start report' }).click();
  await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 20_000 });
  const url = page.url();
  await page.getByRole('button', { name: 'Add consumable' }).click();
  await page.getByLabel('Stock item').selectOption({ label: itemLabel });
  await page.getByLabel('Quantity').last().fill(quantity);
  await page.getByTestId('dsr-photo-input').setInputFiles({ name: 'paper-form.png', mimeType: 'image/png', buffer: PNG });
  await expect(page.getByTestId('dsr-photos')).toContainText('paper-form.png', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 20_000 });
  return url;
}

async function validate(page: Page, supervisor: ScopeActor, url: string) {
  await supervisor.signIn(page);
  await page.goto(url);
  await page.getByRole('button', { name: 'Validate' }).click();
  await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 20_000 });
}

test('JOB-SC-3.2.20 a corrected daily report returns the earlier stock issue and posts the new quantity', async ({ page }) => {
  const run = runId('sc3220');
  const { svc, org, qs, supervisor, wo, item, site } = await setup(run, '10');
  try {
    const itemLabel = `${item.code} · ${item.name}`;
    const url = await fileReport(page, qs, run, wo, itemLabel, '2');
    await validate(page, supervisor, url);
    await expect(page.getByTestId('dsr-stock-posted')).toContainText('Issued', { timeout: 20_000 }); // 2 issued from the site location

    // The site supervisor corrects it: 3, not 2. The report is validated again; the earlier issue goes back and the new one is posted.
    await page.getByRole('button', { name: 'Correct' }).click();
    await page.getByRole('dialog').getByLabel('Reason for the correction').fill('Counted three rods');
    await page.getByRole('dialog').getByRole('button', { name: 'Start correction' }).click();
    await expect(page).toHaveURL(/\/site-reports\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await page.getByLabel('Quantity').last().fill('3');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'submitted', { timeout: 20_000 });
    const correctedUrl = page.url();
    await supervisor.signIn(page);
    await page.goto(correctedUrl);
    await page.getByRole('button', { name: 'Validate' }).click();
    await expect(page.getByTestId('dsr-status')).toHaveAttribute('data-status', 'validated', { timeout: 20_000 });
    await expect(page.getByTestId('dsr-stock-posted')).toBeVisible({ timeout: 20_000 });
    // The site location holds 10 - 3 = 7: the first issue of 2 came back, then 3 went out.
    await expect.poll(async () => Number((await svc.from('stock_balances').select('qty_on_hand').eq('warehouse_id', site.id).eq('item_id', item.id).single()).data?.qty_on_hand), { timeout: 20_000 }).toBe(7);
  } finally {
    await org.drop();
  }
});

test('JOB-SC-3.2.21 a report that uses more than is in stock is still validated and the shortfall is flagged on it', async ({ page }) => {
  const run = runId('sc3221');
  const { org, qs, supervisor, wo, item } = await setup(run, '1');
  try {
    const url = await fileReport(page, qs, run, wo, `${item.code} · ${item.name}`, '5');
    await validate(page, supervisor, url); // validation is never blocked by a short store
    await expect(page.getByTestId('dsr-stock-warning')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('dsr-stock-warning')).toContainText(item.code);
  } finally {
    await org.drop();
  }
});
