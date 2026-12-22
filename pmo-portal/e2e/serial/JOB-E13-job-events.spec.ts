// @e2e-isolation: serial — the STO-1 journey enables the organisation-wide order-receiving setting and restores it; the ENG-1 and PM-2 journeys create and delete their own rows.
/**
 * JOB-E13 — a walked job sends `user_job_started`, then `user_job_done` (story 13.1).
 * Three tracer jobs of docs/jtbd.md §6: ENG-1 (submit my hours), PM-2 (clear what waits for my decision)
 * and STO-1 (receive a delivery). Each journey installs the capture tap before the page loads, walks the job
 * as that role and checks each job’s event pair in order with only the allowlisted keys.
 */
import { randomUUID } from 'node:crypto';
import { test, expect, type Page } from '@playwright/test';
import { chooseOptionById, signIn } from '../helpers';
import { roleJobUser } from '../support/roleJobUser';
import { ORG_ID, PM_ID, runId, serviceClient, need, ok } from '../support/jobFixtures';
import { keeperOf, makeItem, makeWarehouse, runSuffix, userClient } from '../support/stockFixture';

test.setTimeout(120_000);

type Tapped = { event: string; properties: Record<string, unknown> };

/** Create the capture tap before any page script runs (the browser lanes run with no PostHog key). */
async function installTap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __pmoAnalyticsTap: Tapped[] }).__pmoAnalyticsTap = [];
  });
}

async function jobEvents(page: Page): Promise<Tapped[]> {
  const all = await page.evaluate(() => (window as unknown as { __pmoAnalyticsTap?: Tapped[] }).__pmoAnalyticsTap ?? []);
  return all.filter((e) => e.event.startsWith('user_job_'));
}

// One action can start a role job and a cross-functional job. Check the entire
// sequence so a duplicate, an unexpected job or an extra property fails the journey.
async function expectJobEvents(page: Page, ids: string[], completed = false): Promise<void> {
  const starts = ids.map((job_id) => ({ event: 'user_job_started', properties: { job_id } }));
  const finishes = ids.map((job_id) => ({
    event: 'user_job_done', properties: { job_id, duration_ms: expect.any(Number) },
  }));
  await expect.poll(() => jobEvents(page), { timeout: 20_000 })
    .toEqual(completed ? [...starts, ...finishes] : starts);
  if (completed) {
    for (const event of (await jobEvents(page)).slice(ids.length)) {
      expect(event.properties.duration_ms).toBeGreaterThanOrEqual(0);
    }
  }
}

test('JOB-E13 ENG-1 an Engineer enters hours and submits the week: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const engineer = await roleJobUser(admin, 'engineer', runId('e13-eng'), 'Engineer');
  try {
    await installTap(page);
    await engineer.signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/timesheets');
    await expect(page.getByTestId('timesheets-loading')).not.toBeVisible({ timeout: 15_000 });

    await page.getByTestId('timesheets-add-project-control').getByRole('button', { name: 'Add row' }).click();
    await page.getByRole('combobox', { name: 'Add a project' }).click();
    const listbox = page.getByRole('listbox');
    await expect(listbox).toBeVisible({ timeout: 30_000 });
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill('Acme Internal Platform');
    await listbox.getByRole('option', { name: /Acme Internal Platform/ }).first().click();
    await expect(listbox).toBeHidden({ timeout: 10_000 });
    await page.getByRole('group', { name: 'Add row' }).getByRole('button', { name: 'Add row' }).click();
    expect(await jobEvents(page)).toEqual([]);

    await page.getByRole('textbox', { name: /Acme Internal Platform.*Project level.*Mon hours$/i }).fill('8');
    const jobs = ['ENG-1', 'CF-FC-6'];
    await expectJobEvents(page, jobs);

    const submit = page.getByTestId('timesheets-mobile-action-strip').getByRole('button', { name: /^submit (.* hours for )?week/i });
    await expect(submit).toBeEnabled({ timeout: 10_000 });
    await submit.click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: /submit week/i }).click();
    await expect(dialog).not.toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Submitted', { exact: true })).toBeVisible({ timeout: 15_000 });
    await expectJobEvents(page, jobs, true);
  } finally {
    const sheets = await admin.from('timesheets').select('id').eq('user_id', engineer.id);
    const ids = (sheets.data ?? []).map((s) => s.id);
    if (ids.length) {
      ok('entries cleanup', await admin.from('timesheet_entries').delete().in('timesheet_id', ids));
      ok('sheets cleanup', await admin.from('timesheets').delete().in('id', ids));
    }
    await engineer.cleanup();
  }
});

test('JOB-E13 PM-2 a Project Manager opens Approvals and decides a purchase request: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const tag = `E13-PM2 ${Date.now()}`;
  let projectId = '';
  let procurementId = '';
  try {
    projectId = need('project', await admin.from('projects').insert({ org_id: ORG_ID, name: tag, status: 'Ongoing Project', project_manager_id: PM_ID }).select('id').single()).id;
    const version = need('budget version', await admin.from('budget_versions').insert({ org_id: ORG_ID, project_id: projectId, name: tag, version: 1, status: 'Draft' }).select('id').single());
    ok('budget line', await admin.from('budget_line_items').insert({ org_id: ORG_ID, budget_version_id: version.id, category: 'Materials', budgeted_amount: 1_000_000 }));
    ok('budget activate', await admin.from('budget_versions').update({ status: 'Active' }).eq('id', version.id));
    // The Project Manager is the named approver, so the decision is theirs.
    ok('approver', await admin.from('spend_approvers').insert({ org_id: ORG_ID, project_id: projectId, profile_id: PM_ID }));
    procurementId = need('procurement', await admin.from('procurements').insert({
      org_id: ORG_ID, title: `${tag} cable`, project_id: projectId, requested_by_id: '00000000-0000-0000-0000-0000000000a4',
      status: 'Requested', total_value: 400_000, budget_category: 'Materials',
    }).select('id').single()).id;

    await installTap(page);
    await signIn(page, 'pm@acme.test');
    await page.goto('/approvals?scope=procurement');
    const jobs = ['PM-2', 'CF-AP-6'];
    await expectJobEvents(page, jobs);

    // Select the request in the inbox, then open it from the side panel (a client-side move, so the open start stays open) and approve it.
    await page.getByRole('button', { name: new RegExp(tag) }).first().click();
    await page.getByRole('link', { name: 'Open procurement' }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Requested', { timeout: 15_000 });
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByTestId('procurement-status-badge')).toHaveAttribute('data-status', 'Approved', { timeout: 15_000 });
    await expectJobEvents(page, jobs, true);
  } finally {
    if (procurementId) {
      await admin.from('procurement_status_events').delete().eq('procurement_id', procurementId);
      await admin.from('procurements').delete().eq('id', procurementId);
    }
    if (projectId) {
      await admin.from('spend_approvers').delete().eq('project_id', projectId);
      await admin.from('budget_versions').delete().eq('project_id', projectId);
      await admin.from('projects').delete().eq('id', projectId);
    }
  }
});

test('JOB-E13 STO-1 a Storekeeper picks an order and records the receipt: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13');
  const adminUser = await userClient('admin@acme.test');
  const suffix = runSuffix();
  const po = randomUUID();
  const procurement = randomUUID();
  const line = randomUUID();
  const keeper = await roleJobUser(admin, 'storekeeper', runId('e13-sk'));
  const setting = await admin.from('order_receiving_settings').select('enabled').eq('org_id', ORG_ID).maybeSingle();
  try {
    const org = need('org', await admin.from('organizations').select('default_currency').eq('id', ORG_ID).single());
    ok('enable receiving', await adminUser.rpc('set_order_receiving_enabled', { p_enabled: true }));
    const item = await makeItem(adminUser, suffix, 'E13');
    const warehouse = await makeWarehouse(adminUser, suffix, 'E13', 'central');
    await keeperOf(adminUser, warehouse.id, keeper.id);
    ok('procurement', await admin.from('procurements').insert({ id: procurement, org_id: ORG_ID, title: `Receiving ${suffix}`, status: 'Ordered', currency: org.default_currency, requested_by_id: keeper.id, total_value: 1000, approved_total_value: 1000 }));
    ok('line', await admin.from('procurement_items').insert({ id: line, org_id: ORG_ID, procurement_id: procurement, name: item.name, quantity: 40, rate: 25 }));
    ok('order', await admin.from('purchase_orders').insert({ id: po, org_id: ORG_ID, procurement_id: procurement, po_number: `E13-${suffix}`, status: 'Issued', currency: org.default_currency }));
    ok('map', await adminUser.rpc('map_order_stock', { p_item: line, p_stock_item: item.id }));

    await installTap(page);
    await keeper.signIn(page);
    await page.goto(`/stock/new/receive?order=${po}`);
    const jobs = ['STO-1'];
    await expectJobEvents(page, jobs);
    await chooseOptionById(page, page, /^Warehouse/, warehouse.id, warehouse.name);
    await page.getByLabel(/^Counted quantity/).fill('37');
    await page.getByRole('button', { name: 'Record receipt of 1 line', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Record receipt', exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Receipt posted$/ })).toBeVisible({ timeout: 20_000 });
    await expectJobEvents(page, jobs, true);
  } finally {
    await adminUser.rpc('set_order_receiving_enabled', { p_enabled: setting.data?.enabled ?? false });
    if (!setting.data) await admin.from('order_receiving_settings').delete().eq('org_id', ORG_ID);
    await keeper.cleanup();
    // Posted stock is append-only; unique fixture codes permit reruns without editing that history.
  }
});
