// @e2e-isolation: self-isolated — creates a unique project, work order, crew, worker, roster and attendance; retires its role profiles and ends the roster after immutable approval.
import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { jobRoleUser } from './support/jobRole';
import { need } from './support/jobFixtures';
import { inDays, ORG_ID, serviceClient } from './support/jobJourney';
import { markEveryonePresent } from './support/crewJourney';
import { pickComboboxOption, visibleToast } from './helpers';

const fixtures = JSON.parse(readFileSync(new URL('./UXS-3571-role-handover-fixtures.json', import.meta.url), 'utf8')) as {
  journeys: { attendance: { goal: string; sender: string; recipient: string; rejectedViewer: string } };
};
const scenario = fixtures.journeys.attendance;

test.setTimeout(150_000);

test('UXS-3571 attendance is recorded by the crew engineer and approved by the assigned project manager', async ({ page }) => {
  const db = serviceClient('UXS-3571 attendance handover');
  const sender = await jobRoleUser({ service: db, jobRole: scenario.sender, run: `ux3571-attendance-engineer-${crypto.randomUUID()}`, displayName: 'Sari Putri — Crew engineer' });
  const recipient = await jobRoleUser({ service: db, jobRole: scenario.recipient, run: `ux3571-attendance-project-manager-${crypto.randomUUID()}`, displayName: 'Bima Santoso — Project manager' });
  const viewer = await jobRoleUser({ service: db, jobRole: scenario.rejectedViewer, run: `ux3571-attendance-viewer-${crypto.randomUUID()}`, displayName: 'Nia Kusuma — Quantity surveyor' });
  const tag = `UXS-3571 attendance ${crypto.randomUUID()}`;
  let crewId = '';
  let memberWorkerId = '';
  let failure: unknown;

  try {
    const roleRows = need('UXS-3571 attendance actors', await db.from('profiles').select('id,role,built_in_role').in('id', [sender.id, recipient.id, viewer.id]));
    const roleById = new Map(roleRows.map(({ id, built_in_role }) => [id, built_in_role]));
    expect(roleById.get(sender.id)).toBe(scenario.sender);
    expect(roleById.get(recipient.id)).toBe(scenario.recipient);
    expect(roleById.get(viewer.id)).toBe(scenario.rejectedViewer);
    const project = need('UXS-3571 attendance project', await db.from('projects').insert({
      org_id: ORG_ID, name: `${tag} project`, status: 'Ongoing Project', project_manager_id: recipient.id,
    }).select('id').single());
    const workOrder = need('UXS-3571 attendance work order', await db.from('work_orders').insert({
      org_id: ORG_ID, project_id: project.id, title: `${tag} north gate`, status: 'Issued', order_value: 1_000,
      tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id,title').single());
    const crew = need('UXS-3571 attendance crew', await db.from('crews').insert({
      org_id: ORG_ID, code: tag.slice(-18), name: `${tag} crew`, kind: 'own', field_controller_id: sender.id,
    }).select('id').single());
    crewId = crew.id;
    const worker = need('UXS-3571 attendance worker', await db.from('people').insert({ org_id: ORG_ID, kind: 'own', name: `${tag} worker` }).select('id,name').single());
    memberWorkerId = worker.id;
    const validFrom = inDays(-7);
    need('UXS-3571 crew placement', await db.from('crew_members').insert({ org_id: ORG_ID, crew_id: crewId, worker_id: worker.id, valid_from: validFrom }).select('id').single());
    need('UXS-3571 crew work-order roster', await db.from('work_order_crews').insert({ org_id: ORG_ID, work_order_id: workOrder.id, crew_id: crewId, valid_from: validFrom }).select('id').single());

    // Start from the sender's Crews menu, record the day's hours and send the week.
    await sender.signIn(page);
    await page.getByRole('link', { name: 'Crews', exact: true }).click();
    await page.getByRole('tab', { name: 'Attendance', exact: true }).click();
    await pickComboboxOption(page, page, /^Work order$/i, new RegExp(workOrder.title), workOrder.title);
    await expect(page.getByText(worker.name, { exact: true })).toBeVisible({ timeout: 20_000 });
    await markEveryonePresent(page);
    await page.getByRole('textbox', { name: 'Hours for the crew' }).fill('8');
    await page.getByRole('button', { name: 'Save attendance' }).click();
    await expect(visibleToast(page, 'Attendance saved')).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: 'Send the week for approval', exact: true }).click();
    await expect(visibleToast(page, 'Week sent for approval')).toBeVisible({ timeout: 20_000 });
    const sent = need('UXS-3571 attendance sender stamp', await db.from('attendance_days').select('recorded_by,recorded_by_ids,submitted_at,hours').eq('worker_id', worker.id).eq('work_order_id', workOrder.id).single());
    expect(sent.recorded_by).toBe(sender.id);
    expect(sent.recorded_by_ids).toContain(sender.id);
    expect(sent.submitted_at).not.toBeNull();
    expect(Number(sent.hours)).toBe(8);

    // Members can see the roster. Check the viewer's day read and the rendered marks separately.
    await viewer.signIn(page);
    const viewerDay = page.waitForResponse(response => {
      const url = new URL(response.url());
      return response.request().method() === 'GET' && url.pathname.endsWith('/attendance_days')
        && url.searchParams.get('work_order_id') === 'eq.' + workOrder.id && url.searchParams.has('work_date');
    });
    await page.getByRole('link', { name: 'Crews', exact: true }).click();
    await page.getByRole('tab', { name: 'Attendance', exact: true }).click();
    await pickComboboxOption(page, page, /^Work order$/i, new RegExp(workOrder.title), workOrder.title);
    const dayResponse = await viewerDay;
    expect(dayResponse.ok()).toBe(true);
    expect(await dayResponse.json()).toEqual([]);
    await expect(page.getByText(worker.name, { exact: true })).toBeVisible();
    await expect(page.getByTestId('attendance-present-count')).toHaveText('0 of 1 present');
    await expect(page.getByRole('textbox', { name: 'Hours for the crew' })).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save attendance' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Weeks waiting for your approval' })).toHaveCount(0);

    // The assigned Project Manager first sees the submitted hours in their approval queue and records the decision.
    await recipient.signIn(page);
    await page.getByRole('link', { name: 'Crews', exact: true }).click();
    await page.getByRole('tab', { name: 'Attendance', exact: true }).click();
    const waiting = page.getByRole('region', { name: 'Weeks waiting for your approval' });
    const row = waiting.getByRole('row').filter({ hasText: worker.name });
    await expect(row).toContainText(workOrder.title, { timeout: 25_000 });
    await expect(row.getByRole('cell', { name: '8', exact: true })).toBeVisible();
    await row.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(row).toHaveCount(0, { timeout: 20_000 });
    const approved = need('UXS-3571 approved attendance', await db.from('attendance_days').select('recorded_by,approved_by,approved_at,locked_at,hours').eq('worker_id', worker.id).eq('work_order_id', workOrder.id).single());
    expect(approved.recorded_by).toBe(sender.id);
    expect(approved.approved_by).toBe(recipient.id);
    expect(approved.approved_at).not.toBeNull();
    expect(approved.locked_at).not.toBeNull();
    expect(Number(approved.hours)).toBe(8);
  } catch (error) {
    failure = error;
  } finally {
    // Approved attendance is immutable. End the run's inclusive roster and placement yesterday; keep its unique ledger rows as the project does.
    if (crewId) {
      const yesterday = inDays(-1);
      const rosterResult = await db.from('work_order_crews').update({ valid_to: yesterday }).eq('crew_id', crewId);
      if (rosterResult.error) failure = failure ? new AggregateError([failure, rosterResult.error], 'Attendance scenario failed and roster cleanup failed') : rosterResult.error;
      const memberResult = await db.from('crew_members').update({ valid_to: yesterday }).eq('worker_id', memberWorkerId);
      if (memberResult.error) failure = failure ? new AggregateError([failure, memberResult.error], 'Attendance scenario failed and placement cleanup failed') : memberResult.error;
    }
    await viewer.cleanup();
    await recipient.cleanup();
    await sender.cleanup();
  }
  if (failure) throw failure;
});
