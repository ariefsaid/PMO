// @e2e-isolation: self-isolated — owns a disposable organisation (attendance target 90), its HR Officer login, project, crew, people and attendance rows; the organisation and login are removed in finally.
// JOB-RR1130-P1 (role rights, 2880): the HR Officer opens Crews, Attendance rate, and reads a crew's rate against the organisation's target.
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(150_000);

test('JOB-RR1130-P1 an HR Officer reads a crew attendance rate', async ({ page }) => {
  const db = serviceClient('JOB-RR1130-P1');
  const orgId = crypto.randomUUID();
  const run = runId('rr-p1');
  const crewCode = `P1-${run.slice(-8)}`;
  let hr: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, built_in_roles_enabled: true, default_timezone: 'UTC', attendance_target_rate: 90 }));
    hr = await createJobRoleUser(db, orgId, 'hr_officer');
    // e2e-org-day: allow — this journey creates its own UTC organisation, so the UTC day is its organisation day
    const today = new Date().toISOString().slice(0, 10);
    const projectId = need('project', await db.from('projects').insert({ org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id as string;
    const woId = need('order', await db.from('work_orders').insert({ org_id: orgId, project_id: projectId, title: `${run} order`, status: 'Issued', order_value: 0, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single()).id as string;
    const crewId = need('crew', await db.from('crews').insert({ org_id: orgId, code: crewCode, name: `${run} crew`, kind: 'own' }).select('id').single()).id as string;
    const people: string[] = [];
    for (const n of ['Ana', 'Budi']) {
      const id = need(n, await db.from('people').insert({ org_id: orgId, kind: 'own', name: `${run} ${n}` }).select('id').single()).id as string;
      ok('placement', await db.from('crew_members').insert({ org_id: orgId, crew_id: crewId, worker_id: id, valid_from: today }));
      people.push(id);
    }
    ok('roster', await db.from('work_order_crews').insert({ org_id: orgId, work_order_id: woId, crew_id: crewId, valid_from: today }));
    ok('present', await db.from('attendance_days').insert({ org_id: orgId, project_id: projectId, work_order_id: woId, crew_id: crewId, worker_id: people[0], work_date: today, status: 'present', hours: 8, source: 'roster_tick' }));
    ok('absent', await db.from('attendance_days').insert({ org_id: orgId, project_id: projectId, work_order_id: woId, crew_id: crewId, worker_id: people[1], work_date: today, status: 'absent', source: 'roster_tick' }));

    await hr.signIn(page);
    await page.goto('/crews?view=rate');
    const row = page.getByRole('row', { name: new RegExp(crewCode) });
    await expect(row).toBeVisible({ timeout: 30_000 });
    await expect(row).toContainText('50%');
    await expect(row).toContainText('90%');
    await expect(row.getByText('Below target')).toBeVisible();
  } finally {
    removeJobOrganization(orgId);
    if (hr) ok('login cleanup', await db.auth.admin.deleteUser(hr.id));
  }
});
