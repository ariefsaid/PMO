// @e2e-isolation: serial — it sets the seed organisation's capture-triggered task template (an org-global rule every captured work order follows), archives the live ones first and restores them in finally; it owns its template, project, project-control, quality-inspector and Admin logins and work order. Serial also keeps its inspector the one active holder of that job role, so the check's owner resolves.
/**
 * JOB-3192 (#3192, map #2516) — the project-control manager who captures a client's work order opens the project's tasks
 * and sees the standard checks together in ONE task group named after the work order, with its done/open roll-up; grouping
 * the list by work order puts the same checks under that work order.
 * Setup an Admin would do: the organisation's standard checks are a "Checks" task template applied when a work order is
 * captured (#3194), with two checks (a job role and days each), saved through the Administration screen's save.
 * AC-TTPL-016: the check owned by the quality inspector role lands in that person's My tasks.
 */
import { expect, test } from '@playwright/test';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from '../support/jobFixtures';
import { roleJobUser } from '../support/roleJobUser';
import { seedSession, signInJourneyActor } from '../support/seedSession';

test.setTimeout(180_000);

const svc = serviceClient('JOB-3192');
let pcm: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let admin: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let inspector: Awaited<ReturnType<typeof roleJobUser>> | undefined;
let projectId = '';
let liveBefore: string[] = [];
let mine = '';

test.afterEach(async () => {
  if (projectId) {
    await svc.from('tasks').delete().eq('project_id', projectId);
    await svc.from('task_groups').delete().eq('project_id', projectId);
    await cleanupAll(svc, [['work_orders', 'project_id', [projectId]], ['projects', 'id', [projectId]]]);
  }
  if (mine) await svc.from('task_templates').delete().eq('id', mine);
  if (liveBefore.length) await svc.from('task_templates').update({ archived_at: null }).in('id', liveBefore);
  await pcm?.cleanup();
  await admin?.cleanup();
  await inspector?.cleanup();
  mine = ''; liveBefore = []; projectId = ''; pcm = undefined; admin = undefined; inspector = undefined;
});

test('AC-TTPL-016 JOB-3192 the captured work order shows its standard checks in one task group, and the list groups by work order', async ({ page }) => {
  const run = runId('J3192');
  const title = `${run} pump skid`;
  pcm = await roleJobUser(svc, 'project_control_manager', `${run}-pcm`);
  inspector = await roleJobUser(svc, 'quality_inspector', `${run}-qi`);
  projectId = need('project', await svc.from('projects').insert({
    org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    contract_value: 900_000_000_000, tax_treatment: 'exclusive', tax_amount: 0, tax_rate: 0,
  }).select('id').single()).id as string;
  // Only this run's capture template may fire: park the organisation's live ones, restored in afterEach.
  liveBefore = need('live capture templates', await svc.from('task_templates').select('id').eq('org_id', ORG_ID)
    .eq('auto_event', 'work_order_captured').is('archived_at', null)).map((r) => r.id as string);
  if (liveBefore.length) ok('park capture templates', await svc.from('task_templates').update({ archived_at: new Date().toISOString() }).in('id', liveBefore));
  admin = await roleJobUser(svc, 'administrator', `${run}-admin`, 'Admin');
  const asAdmin = await seedSession(admin.email, admin.password);
  mine = need('checks template', await asAdmin.rpc('set_task_template', { p_id: null, p_payload: {
    name: 'Checks', record_type: 'work_order', auto_event: 'work_order_captured', items: [
      { key: 'a', parent_key: null, name: `${run} drawings checked`, description: null, owner: { kind: 'job_role', job_role: 'quality_inspector' }, timing: { anchor: 'applied', start_offset_days: 0, duration_days: 3 }, depends_on: [] },
      { key: 'b', parent_key: null, name: `${run} material checked`, description: null, owner: { kind: 'job_role', job_role: 'storekeeper' }, timing: { anchor: 'applied', start_offset_days: 0, duration_days: 5 }, depends_on: [] },
    ] } })) as string;

  // 1. The issuer captures the work order.
  await signInJourneyActor(page, pcm.email, pcm.password);
  await page.goto(`/projects/${projectId}/orders`);
  await page.getByRole('button', { name: 'New work order' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel(/^Title/).fill(title);
  await form.getByTestId('wo-order-value').fill('150000000');
  await form.getByRole('button', { name: 'Create draft' }).click();
  await expect(page).toHaveURL(/\/work-orders\/[0-9a-f-]{36}$/, { timeout: 20_000 });

  const wo = need('work order', await svc.from('work_orders').select('id').eq('project_id', projectId).eq('title', title).single());
  await expect.poll(async () => (await svc.from('tasks').select('task_group_id').eq('work_order_id', wo.id as string)).data?.filter((t) => t.task_group_id).length, { timeout: 15_000 }).toBe(2);
  // #3847: the capture template marks its tasks as checks, so the Draft lists both.
  await page.reload();
  await expect(page.getByTestId('wo-checks').getByRole('listitem')).toHaveCount(2, { timeout: 20_000 });

  // 2. The project's tasks show one group named after the work order, holding both checks, none done yet.
  await page.goto(`/projects/${projectId}/tasks?scope=all`);
  const groupRow = page.getByRole('row').filter({ hasText: `${title}: Checks` });
  await expect(groupRow).toBeVisible({ timeout: 20_000 });
  await expect(groupRow).toContainText('2 open');
  await expect(groupRow.getByRole('progressbar', { name: 'Group progress' })).toHaveAttribute('aria-valuenow', '0');
  await expect(page.getByRole('button', { name: `Open task ${run} drawings checked` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open task ${run} material checked` })).toBeVisible();

  // 3. Grouping by work order puts the same checks together under the work order.
  // The grouping choice sits in the Tasks card's Settings menu.
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('menuitemradio', { name: 'By work order' }).click();
  await page.keyboard.press('Escape');
  const woRow = page.getByRole('row').filter({ hasText: title }).filter({ hasText: '2 open' });
  await expect(woRow).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: `${title}: Checks` })).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Open task ${run} drawings checked` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Open task ${run} material checked` })).toBeVisible();

  // 4. The check owned by the quality inspector role is in that person's My tasks.
  await signInJourneyActor(page, inspector.email, inspector.password);
  await page.goto('/my-tasks');
  await expect(page.getByRole('main').getByRole('link', { name: `${run} drawings checked` })).toBeVisible({ timeout: 20_000 });
});
