// @e2e-isolation: self-isolated — owns a disposable organisation (hide-prices ON, set as an Admin would), its logins, project, areas, contract lines, rates and work order; the whole organisation and logins are removed in finally.
// JOB-WSR (#3191): the engineering role that checks rates reads, on the work order's own screen, the rate that applies to each scope line and
// the line value; a role without the price right sees the same table with no rate. Neither opens the project's rate list.
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { jobRoleUser } from './support/jobRole';

test.setTimeout(180_000);

async function seed(jobRole: 'lead_engineer' | 'engineer', tag: string) {
  const db = serviceClient(`JOB-WSR ${tag}`);
  const orgId = crypto.randomUUID();
  const run = runId(tag);
  ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true }));
  const actor = await createJobRoleUser(db, orgId, jobRole);
  const admin = await jobRoleUser({ jobRole: 'administrator', role: 'Admin', org: orgId, service: db, run, displayName: 'Journey Admin' });
  // The organisation hides prices from requesters, set as an Admin does it in Administration.
  const adminClient = serviceClient(`JOB-WSR ${tag} admin`);
  ok('Admin sign-in', await adminClient.auth.signInWithPassword({ email: admin.email, password: admin.password }));
  ok('hide prices', await adminClient.rpc('set_hide_prices_enabled', { p_enabled: true }));
  const projectId = crypto.randomUUID();
  ok('project', await db.from('projects').insert({ id: projectId, org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }));
  const areaId = need('area', await db.from('work_order_areas').insert({ org_id: orgId, code: 'N', name: 'North' }).select('id').single()).id as string;
  const woId = need('work order', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} site works`, status: 'Issued', issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD', area_id: areaId }).select('id').single()).id as string;
  const line = async (code: string, desc: string, rate: number, qty: number) => {
    const id = need('contract line', await db.from('boq_items').insert({ org_id: orgId, project_id: projectId, item_code: `${run}-${code}`, description: desc, unit: 'm', quantity: qty, rate }).select('id').single()).id as string;
    ok('allocation', await db.from('work_order_lines').insert({ org_id: orgId, work_order_id: woId, boq_item_id: id, quantity: qty }));
    return id;
  };
  const north = await line('L1', 'Pipe laying', 5, 100);
  await line('L2', 'Hot tapping', 7, 10);
  await line('L3', 'Field joint coating', 0, 4); // no rate for the area, none on the contract
  ok('area rate', await db.from('boq_item_area_rates').insert({ org_id: orgId, project_id: projectId, boq_item_id: north, area_id: areaId, rate: 8.5, set_by: admin.id }));
  return { db, orgId, run, actor, adminId: admin.id, woId };
}

test('AC-WSR-011 a Lead Engineer reads the area rate, the contract rate and each line value on the work order screen', async ({ page }) => {
  const s = await seed('lead_engineer', 'wsr-lead');
  try {
    await s.actor.signIn(page);
    await page.goto(`/work-orders/${s.woId}`);
    const scope = page.getByRole('region', { name: 'Scope and progress' });
    await expect(scope).toBeVisible({ timeout: 30_000 });
    const north = scope.getByRole('row', { name: new RegExp(`${s.run}-L1`) });
    await expect(north).toContainText('8.5', { timeout: 30_000 });
    await expect(north).toContainText('Area rate');
    await expect(north).toContainText('$850');
    const plain = scope.getByRole('row', { name: new RegExp(`${s.run}-L2`) });
    await expect(plain).toContainText('Contract rate');
    await expect(plain).not.toContainText('Area rate');
    await expect(plain).toContainText('$70');
    // a line with no rate says so and links to it in the rate list, where the Lead Engineer reads the rate column too
    const none = scope.getByRole('row', { name: new RegExp(`${s.run}-L3`) });
    await expect(none).toContainText('No rate');
    await none.getByRole('link', { name: 'Open in the rate list' }).click();
    await expect(page).toHaveURL(/\/projects\/[^/]+\/contract/, { timeout: 30_000 });
    const drawer = page.locator('[data-drawer-panel]');
    await expect(drawer.getByText('Field joint coating').first()).toBeVisible({ timeout: 30_000 });
    await expect(drawer.getByText('Rate (USD)')).toBeVisible();
    await drawer.getByRole('link', { name: 'Open full page' }).waitFor({ state: 'visible' });
  } finally {
    removeJobOrganization(s.orgId);
    for (const id of [s.actor.id, s.adminId]) ok('login cleanup', await s.db.auth.admin.deleteUser(id));
  }
});

test('AC-WSR-011 an Engineer without the price right sees the scope lines with no rate and no value', async ({ page }) => {
  const s = await seed('engineer', 'wsr-eng');
  try {
    await s.actor.signIn(page);
    await page.goto(`/work-orders/${s.woId}`);
    const scope = page.getByRole('region', { name: 'Scope and progress' });
    await expect(scope.getByRole('row', { name: new RegExp(`${s.run}-L1`) })).toBeVisible({ timeout: 30_000 });
    await expect(scope.getByText('Pipe laying')).toBeVisible();
    for (const text of ['Area rate', 'Contract rate', 'Line value', 'No rate', '$850', '$70']) await expect(scope.getByText(text)).toHaveCount(0);
  } finally {
    removeJobOrganization(s.orgId);
    for (const id of [s.actor.id, s.adminId]) ok('login cleanup', await s.db.auth.admin.deleteUser(id));
  }
});
