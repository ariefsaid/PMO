// @e2e-isolation: self-isolated — its own organisation, project manager login, project, work order, labour switch, class rate, crew member and attendance; deletes the organisation and its users in finally.
// JOB-PM crew hours (#2822): a project manager reads plan versus actual for a work order on their project, and the crew-hours
// actual includes the approved hours of a crew member with no login (costed by class), not only timesheet hours.
import { test, expect } from '@playwright/test';
import { inDays, serviceClient, need } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);

test('JOB-PM a project manager sees approved no-login attendance in the work order crew-hours actual', async ({ page }) => {
  const db = serviceClient('JOB-PM-crew-hours');
  const must = need('JOB-PM-crew-hours');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Crew hours ${crypto.randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const pm = await createJobRoleUser(db, org.id, 'project_manager');

  try {
    const project = must('project', await db.from('projects').insert({
      org_id: org.id, name: 'Jetty repair', status: 'Ongoing Project', currency: 'USD', project_manager_id: pm.id,
    }).select('id').single());
    const wo = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, wo_number: 'WO-1', title: 'Deck', status: 'Issued', order_value: 90_000,
      tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const crew = must('crew', await db.from('crews').insert({ org_id: org.id, code: 'DECK', name: 'Deck crew' }).select('id').single());
    const person = must('crew member', await db.from('people').insert({ org_id: org.id, kind: 'own', code: 'NL-1', name: 'Crew member with no login' }).select('id').single());
    must('labour switch', await db.from('labour_cost_settings').upsert({ org_id: org.id, enabled: true }).select('org_id'));
    const cls = must('labour class', await db.from('labour_cost_classes').insert({ org_id: org.id, code: 'deck', name: 'Deck hand' }).select('id').single());
    must('class rate', await db.from('labour_cost_rates').insert({
      org_id: org.id, subject_kind: 'class', class_id: cls.id, basis: 'hourly', amount: 20, overtime_multiplier: 1.5, day_hours: 8,
      month_hours: 173, effective_from: inDays(-30),
    }).select('id'));
    must('class', await db.from('labour_class_assignments').insert({ org_id: org.id, worker_id: person.id, class_id: cls.id, effective_from: inDays(-30) }).select('id'));
    // A no-login week is approved on the attendance itself: 6 hours present on the work order yesterday.
    must('attendance', await db.from('attendance_days').insert({
      org_id: org.id, worker_id: person.id, work_order_id: wo.id, project_id: project.id, crew_id: crew.id, work_date: inDays(-1),
      status: 'present', hours: 6, source: 'roster_tick', submitted_at: new Date().toISOString(), approved_at: new Date().toISOString(),
    }).select('id'));

    await pm.signIn(page);
    await page.goto(`/projects/${project.id}/orders`);
    await expect(page.getByTestId(`wo-pva-row-${wo.id}`)).toBeVisible({ timeout: 30_000 });
    // The goal: the six approved hours count as crew hours for the project manager.
    await expect(page.getByTestId('wo-pva-project-hours').getByTestId('wo-pva-hours-crew')).toHaveText('6', { timeout: 30_000 });
  } finally {
    removeJobOrganization(org.id);
    await pm.remove();
  }
});
