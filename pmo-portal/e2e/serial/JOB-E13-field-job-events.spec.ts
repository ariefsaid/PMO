// @e2e-isolation: serial — the CF-FC-4 journey sets the organisation's material-request approval chain (an org-wide singleton) and restores it in finally; the other journeys create and delete their own rows (the append-only stock ledger keeps its unique-coded rows).
/**
 * JOB-E13 field lane — a walked field job sends `user_job_started`, then `user_job_done` (story 13.2).
 * ENG-9 (Engineer), STO-2 and CF-SK-2 (storekeeper issue), ENG-7 (Engineer issue), STO-3 and CF-SK-2 (storekeeper transfer),
 * CF-FC-4 (material coordinator) and CF-EQ-1 (equipment officer). The foreman and the field user
 * have only waiting jobs, so they have no journey. Each journey installs the capture tap before the page loads and
 * asserts, per job id of the boundary, one start and then one done.
 */
import { test, expect, type Page } from '@playwright/test';
import { exactly, pickComboboxOption } from '../helpers';
import { roleJobUser } from '../support/roleJobUser';
import { cleanupAll, need, ok, ORG_ID, projectWithWorkOrders, runId, serviceClient } from '../support/jobFixtures';
import { makeItem, makeWarehouse, makeWorkItem, keeperOf, postReceive, runSuffix, SEED_PROJECT_NAME, userClient } from '../support/stockFixture';
import { chooseItem } from '../support/jobStock';
import { orgToday } from '../support/jobJourney';
import { seedWorkOrder } from '../support/crewJourney';
import { addIssueType, cleanSiteIssue } from '../siteIssueFixture';

test.setTimeout(180_000);

type Tapped = { event: string; properties: Record<string, unknown> };

async function installTap(page: Page): Promise<void> {
  await page.addInitScript(() => {
    (window as unknown as { __pmoAnalyticsTap: Tapped[] }).__pmoAnalyticsTap = [];
  });
}

async function jobEvents(page: Page): Promise<Tapped[]> {
  const all = await page.evaluate(() => (window as unknown as { __pmoAnalyticsTap?: Tapped[] }).__pmoAnalyticsTap ?? []);
  return all.filter((e) => e.event.startsWith('user_job_'));
}

/** For each id of the boundary: the start comes before the done, and no key goes beyond the allowlist. */
async function expectStartThenDone(page: Page, ...jobIds: string[]): Promise<void> {
  for (const id of jobIds) {
    await expect.poll(async () => (await jobEvents(page)).filter((e) => e.properties.job_id === id).map((e) => e.event), { timeout: 20_000, message: id })
      .toEqual(['user_job_started', 'user_job_done']);
    const [started, done] = (await jobEvents(page)).filter((e) => e.properties.job_id === id);
    expect(started.properties).toEqual({ job_id: id });
    expect(Object.keys(done.properties).sort()).toEqual(['duration_ms', 'job_id']);
  }
}

async function expectStarted(page: Page, ...jobIds: string[]): Promise<void> {
  for (const id of jobIds) {
    await expect.poll(async () => (await jobEvents(page)).filter((e) => e.properties.job_id === id).map((e) => e.event), { timeout: 20_000, message: id })
      .toEqual(['user_job_started']);
  }
}

test('JOB-E13 ENG-9 an Engineer files an incident: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13-eng9');
  const run = `E2E-E13-${Date.now()}`;
  const wo = await seedWorkOrder(admin, 'JOB-E13-eng9', run, 'plant');
  const engineer = await roleJobUser(admin, 'engineer', runId('e13-eng9'), 'Engineer');
  try {
    await addIssueType(`${run} near miss`);
    await installTap(page);
    await engineer.signIn(page);
    await page.goto(`/incidents?project=${wo.projectId}`);
    await page.getByRole('button', { name: /file incident/i }).click();
    const dialog = page.getByRole('dialog');
    await expectStarted(page, 'ENG-9', 'CF-FC-3');
    await dialog.getByLabel(/^type/i).selectOption({ label: `${run} near miss` });
    await dialog.getByLabel(/severity/i).selectOption('Low');
    await dialog.getByLabel(/^Date/i).fill(orgToday());
    await pickComboboxOption(dialog, page, /^Work order/, new RegExp(wo.title));
    await dialog.getByRole('button', { name: /^file incident$/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 20_000 });
    await expectStartThenDone(page, 'ENG-9', 'CF-FC-3');
  } finally {
    await cleanSiteIssue(`${run} near miss`);
    await admin.from('incident_types').delete().eq('label', `${run} near miss`);
    await admin.from('work_orders').delete().eq('id', wo.workOrderId);
    await admin.from('projects').delete().eq('id', wo.projectId);
    await engineer.cleanup();
  }
});

for (const { role, jobs } of [
  { role: 'storekeeper', jobs: ['STO-2', 'CF-SK-2'] },
  { role: 'engineer', jobs: ['ENG-7'] },
]) test(`JOB-E13 ${jobs.join(' ')} the ${role} issues stock to a project: start, then done`, async ({ page }) => {
  const service = serviceClient('JOB-E13-issue');
  const sfx = runSuffix();
  const adminUser = await userClient('admin@acme.test');
  const item = await makeItem(adminUser, sfx, 'E13I');
  const wh = await makeWarehouse(adminUser, sfx, 'E13W', 'site');
  const work = await makeWorkItem(adminUser, sfx);
  const keeper = await roleJobUser(service, role, runId(`e13-${role}`));
  try {
    await keeperOf(adminUser, wh.id, keeper.id);
    await postReceive(adminUser, wh.id, item.id, '100');

    await installTap(page);
    await keeper.signIn(page);
    await page.goto('/stock/new/issue');
    await expectStarted(page, ...jobs);
    await pickComboboxOption(page, page, /^Warehouse/, exactly(wh.name), wh.code);
    await pickComboboxOption(page, page, /^Project/, exactly(SEED_PROJECT_NAME), SEED_PROJECT_NAME);
    await pickComboboxOption(page, page, /^Work item/, exactly(`${work.item_code} - ${work.description}`));
    await page.getByRole('combobox', { name: /^Item/ }).click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(item.code);
    await page.getByRole('option', { name: new RegExp(item.code) }).click();
    await page.getByLabel(/^Quantity/).fill('5');
    await page.getByRole('button', { name: 'Post issue' }).click();
    await page.getByRole('dialog', { name: 'Post this issue?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await expectStartThenDone(page, ...jobs);
  } finally {
    // Posted stock is append-only; unique fixture codes permit reruns without editing that history.
    await keeper.cleanup();
  }
});

test('JOB-E13 STO-3 CF-SK-2 the storekeeper moves stock to another store: start, then done', async ({ page }) => {
  const service = serviceClient('JOB-E13-transfer');
  const sfx = runSuffix();
  const adminUser = await userClient('admin@acme.test');
  const item = await makeItem(adminUser, sfx, 'E13T');
  const from = await makeWarehouse(adminUser, sfx, 'E13F', 'site');
  const to = await makeWarehouse(adminUser, sfx, 'E13D', 'site');
  const keeper = await roleJobUser(service, 'storekeeper', runId('e13-transfer'));
  try {
    for (const store of [from, to]) await keeperOf(adminUser, store.id, keeper.id);
    await postReceive(adminUser, from.id, item.id, '10');

    await installTap(page);
    await keeper.signIn(page);
    await page.goto('/stock/new/transfer');
    await expectStarted(page, 'STO-3', 'CF-SK-2');
    await pickComboboxOption(page, page, /^From warehouse/, exactly(from.name), from.code);
    await pickComboboxOption(page, page, /^To warehouse/, exactly(to.name), to.code);
    await chooseItem(page, item.code);
    await page.getByLabel(/^Quantity/).fill('6');
    await page.getByRole('button', { name: 'Post stock transfer' }).click();
    await page.getByRole('dialog', { name: 'Post this stock transfer?' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page).toHaveURL(/\/stock\/documents\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await expectStartThenDone(page, 'STO-3', 'CF-SK-2');
    const balances = need('balances', await service.from('stock_balances').select('warehouse_id, qty_on_hand').eq('item_id', item.id));
    expect(Object.fromEntries(balances.map((b) => [b.warehouse_id, Number(b.qty_on_hand)]))).toEqual({ [from.id]: 4, [to.id]: 6 });
  } finally {
    // Posted stock is append-only, as above.
    await keeper.cleanup();
  }
});

test('JOB-E13 CF-FC-4 a material coordinator sends a material request: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13-fc4');
  const sfx = runSuffix();
  let ownProjectId = '';
  let woIds: string[] = [];
  let requestId = '';
  let priorChain: unknown[] | null = null;
  const requester = await roleJobUser(admin, 'material_coordinator', `E13FC4-${sfx}-req`);
  const engineer = await roleJobUser(admin, 'engineer', `E13FC4-${sfx}-eng`);
  try {
    const fx = await projectWithWorkOrders(admin, `E13FC4-${sfx}`, ['Concrete']);
    ownProjectId = fx.projectId; woIds = fx.workOrders.map((w) => w.id);
    const wo = fx.workOrders[0];
    const adminUser = await userClient('admin@acme.test');
    ok('site location', await admin.from('stock_warehouses').insert({ code: `E2E-S${sfx}`, name: `E2E site ${sfx}`, kind: 'site', project_id: ownProjectId, org_id: ORG_ID }));
    const item = await makeItem(adminUser, sfx, 'P');
    priorChain = need('prior chain', await admin.from('approval_chain_steps').select('position, role, job_role, label, only_over_plan').eq('org_id', ORG_ID).order('position'));
    ok('chain', await adminUser.rpc('mrq_set_chain', { p_steps: [{ job_role: 'engineer', label: 'Engineer check', only_over_plan: false }] }));

    await installTap(page);
    await requester.signIn(page);
    await page.goto('/material-requests/new');
    await expectStarted(page, 'CF-FC-4');
    await page.getByRole('combobox', { name: /^project/i }).click();
    await page.getByRole('option', { name: `E13FC4-${sfx} project` }).click();
    await page.getByRole('combobox', { name: /^work order/i }).click();
    await page.getByRole('option', { name: `${wo.number} · ${wo.title}` }).click();
    await pickComboboxOption(page, page, /^item/i, exactly(item.name), item.code);
    await page.getByLabel(/^quantity/i).fill('10');
    // The work order has no material plan, so the request needs a reason.
    await page.getByLabel(/why do you need this without a plan/i).fill('Extra for the slab');
    await page.getByRole('button', { name: 'Send for approval' }).click();
    await expect(page).toHaveURL(/\/material-requests\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    requestId = page.url().split('/').pop() ?? '';
    await expectStartThenDone(page, 'CF-FC-4');
  } finally {
    if (priorChain) {
      ok('restore chain', await admin.from('approval_chain_steps').delete().eq('org_id', ORG_ID));
      if (priorChain.length > 0) {
        ok('restore chain rows', await admin.from('approval_chain_steps').insert(
          priorChain.map((s) => ({ ...(s as Record<string, unknown>), org_id: ORG_ID })) as never));
      }
    }
    if (requestId) await admin.from('material_requests').delete().eq('id', requestId);
    await admin.from('stock_warehouses').delete().eq('code', `E2E-S${sfx}`);
    await cleanupAll(admin, [
      ['work_orders', 'id', woIds],
      ['projects', 'id', ownProjectId ? [ownProjectId] : []],
    ]).catch(() => undefined);
    await engineer.cleanup();
    await requester.cleanup();
  }
});

test('JOB-E13 CF-EQ-1 the equipment officer saves a machine status: start, then done', async ({ page }) => {
  const admin = serviceClient('JOB-E13-eq1');
  const code = `000-E13EQ1-${Date.now().toString(36)}`;
  const officer = await roleJobUser(admin, 'equipment_officer', runId('e13-eq1'));
  const asset = need('asset', await admin.from('equipment_assets').insert({ org_id: ORG_ID, code, name: 'Excavator', default_unit: 'hours' }).select('id').single());
  try {
    await installTap(page);
    await officer.signIn(page);
    await page.goto('/equipment/availability');
    await expect(page.getByLabel(`Status of ${code}`)).toBeVisible({ timeout: 20_000 });
    expect((await jobEvents(page)).filter((e) => e.properties.job_id === 'CF-EQ-1')).toEqual([]);
    await page.getByLabel(`Status of ${code}`).selectOption('ready');
    await expectStarted(page, 'CF-EQ-1');
    await page.getByRole('button', { name: 'Save statuses' }).click();
    await expect(page.getByRole('button', { name: `Upload file for ${code}` }).or(page.getByLabel(`Status of ${code}`))).toBeVisible({ timeout: 20_000 });
    await expectStartThenDone(page, 'CF-EQ-1');
  } finally {
    await admin.from('equipment_downtime_proofs').delete().eq('asset_id', asset.id);
    await admin.from('equipment_status_days').delete().eq('asset_id', asset.id);
    await admin.from('equipment_status_history').delete().eq('asset_id', asset.id);
    await admin.from('equipment_assets').delete().eq('id', asset.id);
    await officer.cleanup();
  }
});
