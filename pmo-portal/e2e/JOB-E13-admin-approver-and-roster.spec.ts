// @e2e-isolation: self-isolated — owns its project, work order, approver login, crew and person; the approver rule is scoped to its own project and everything is removed in finally.
/** JOB-E13 administration lane: an Admin names a project's spend approver (ADM-2) and rosters a crew (CF-HR-3). Each job sends one start and, after its save, one done. */
import { test, expect } from '@playwright/test';
import { pickComboboxOption, signIn } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';
import { cleanupAll, need, ok, ORG_ID, ownProject, projectWithWorkOrders, runId, serviceClient } from './support/jobFixtures';
import { inDays, orgToday } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(150_000);

test('JOB-E13 ADM-2 an Admin adds a spend approver for a project', async ({ page }) => {
  const db = serviceClient('JOB-E13 ADM-2');
  const run = runId('e13adm2');
  const approver = await roleJobUser(db, 'project_manager', `${run}-pm`);
  let projectId = '';
  try {
    projectId = await ownProject(db, `${run} project`);
    await installJobTap(page);
    await signIn(page, 'admin@acme.test');
    await page.goto('/administration/accounting#spend-approvers');
    const section = page.getByRole('region', { name: 'Spend approvers' });
    await section.getByRole('button', { name: 'Add project approver' }).click();
    const form = page.getByRole('dialog', { name: 'Add a project approver' });
    await pickComboboxOption(form, page, /^Project/, new RegExp(`${run} project`), run);
    await pickComboboxOption(form, page, /^Person/, new RegExp(`${run}-pm`), `${run}-pm`);
    await form.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(form).toBeHidden();
    // The approver is only staged: nothing is saved and the job is not done yet.
    await expect(page.getByText('1 unsaved change', { exact: true })).toBeVisible();
    expect(need('staged', await db.from('spend_approvers').select('id').eq('project_id', projectId))).toEqual([]);
    await expectJobEvents(page, 'ADM-2', ['user_job_started']);

    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(section.getByRole('group', { name: `${run} project` })).toContainText(`${run}-pm`, { timeout: 15_000 });
    await expectJobEvents(page, 'ADM-2', ['user_job_started', 'user_job_done']);
    expect(need('approver', await db.from('spend_approvers').select('profile_id').eq('project_id', projectId))).toEqual([{ profile_id: approver.id }]);
  } finally {
    await cleanupAll(db, [['spend_approvers', 'project_id', projectId ? [projectId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await approver.cleanup();
  }
});

test('JOB-E13 CF-HR-3 an Admin rosters a crew on a work order', async ({ page }) => {
  const db = serviceClient('JOB-E13 CF-HR-3');
  const run = runId('e13hr3');
  let projectId = ''; let workOrderId = ''; let crewId = ''; let personId = '';
  const from = orgToday(); const to = inDays(5);
  try {
    const fx = await projectWithWorkOrders(db, run, ['Pipe rack']);
    projectId = fx.projectId; workOrderId = fx.workOrders[0].id;
    crewId = need('crew', await db.from('crews').insert({ org_id: ORG_ID, code: run.slice(-18), name: `${run} crew`, kind: 'own' }).select('id').single()).id;
    personId = need('person', await db.from('people').insert({ org_id: ORG_ID, kind: 'own', name: `${run} worker` }).select('id').single()).id;
    ok('placement', await db.from('crew_members').insert({ org_id: ORG_ID, crew_id: crewId, worker_id: personId, valid_from: from }));

    await installJobTap(page);
    await signIn(page, 'admin@acme.test');
    await page.goto(`/crews?view=roster&wo=${workOrderId}`);
    await page.getByRole('button', { name: 'Roster a crew' }).click();
    const form = page.getByRole('dialog', { name: 'Roster a crew' });
    await pickComboboxOption(form, page, /^crew/i, new RegExp(`${run} crew`), run);
    await form.getByLabel(/^from/i).fill(from);
    await form.getByLabel(/^to/i).fill(to);
    await expectJobEvents(page, 'CF-HR-3', ['user_job_started']);
    await form.getByRole('button', { name: 'Roster a crew' }).click();
    await expect(form).toBeHidden({ timeout: 15_000 });
    await expect(page.getByRole('row').filter({ hasText: `${run} crew` })).toBeVisible({ timeout: 15_000 });
    await expectJobEvents(page, 'CF-HR-3', ['user_job_started', 'user_job_done']);
    expect(need('roster', await db.from('work_order_crews').select('crew_id, valid_from, valid_to').eq('work_order_id', workOrderId)))
      .toEqual([{ crew_id: crewId, valid_from: from, valid_to: to }]);
  } finally {
    const own = (id: string) => (id ? [id] : []);
    await cleanupAll(db, [
      ['work_order_crews', 'crew_id', own(crewId)], ['crew_members', 'crew_id', own(crewId)], ['crews', 'id', own(crewId)], ['people', 'id', own(personId)],
      ['work_orders', 'id', own(workOrderId)], ['projects', 'id', own(projectId)],
    ]);
  }
});
