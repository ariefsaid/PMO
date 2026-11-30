// @e2e-isolation: self-isolated — creates its own organisation (labour cost switched on with a rate), disposable foreman and project control manager logins, person, project, work order with an area, crew, placement and roster; removes the organisation and the users in finally.
/**
 * JOB-SC-8.10 — time comes from the daily report, not from clock-in. A rostered foreman clocks in inside the work area on the phone with the labour cost
 * switched on and a rate set. Goal: the clock-in records the day for attendance, but it makes no timesheet line and the work order's cost shows no labour
 * (the Project Control Manager reads the cost area): hours reach cost only through a decided daily report or an approved timesheet.
 */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { inDays, ORG_TIMEZONE } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(240_000);

test('JOB-SC-8.10 a clock-in records attendance but adds no timesheet line and no labour cost', async ({ page }) => {
  const svc = serviceClient('JOB-SC-8.10');
  const run = runId('sc810');
  const orgId = need('organisation', await svc.from('organizations').insert({
    name: `${run} organisation`, default_currency: 'USD', default_timezone: ORG_TIMEZONE, built_in_roles_enabled: true,
  }).select('id').single()).id;
  const users: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];
  const contexts: import('@playwright/test').BrowserContext[] = [];
  try {
    const supervisor = await createJobRoleUser(svc, orgId, 'site_supervisor');
    users.push(supervisor);
    const foreman = await createJobRoleUser(svc, orgId, 'foreman');
    users.push(foreman);
    const pcm = await createJobRoleUser(svc, orgId, 'project_control_manager');
    users.push(pcm);
    const projectId = need('project', await svc.from('projects').insert({
      org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', project_manager_id: pcm.id,
    }).select('id').single()).id;
    const workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: orgId, project_id: projectId, title: `${run} slab`, status: 'Issued', order_value: 1000,
      tax_treatment: 'exclusive', tax_amount: 0, area_lat: -6.2, area_lng: 106.8, area_radius_m: 150,
    }).select('id').single()).id;
    const cls = need('labour class', await svc.from('labour_cost_classes').insert({ org_id: orgId, code: 'site', name: 'Site crew' }).select('id').single());
    ok('labour switch', await svc.from('labour_cost_settings').upsert({ org_id: orgId, enabled: true }).select('org_id'));
    ok('rate', await svc.from('labour_cost_rates').insert({
      org_id: orgId, subject_kind: 'person', person_id: foreman.id, class_id: cls.id, basis: 'hourly', amount: 100_000,
      overtime_multiplier: 1.5, day_hours: 8, month_hours: 173, effective_from: inDays(-30),
    }).select('id'));
    const crewId = need('crew', await svc.from('crews').insert({
      org_id: orgId, code: `SC-${run.slice(-8)}`, name: `${run} crew`, kind: 'own', field_controller_id: supervisor.id,
    }).select('id').single()).id;
    const personId = need('person', await svc.from('people').insert({ org_id: orgId, kind: 'own', name: `${run} foreman`, profile_id: foreman.id }).select('id').single()).id;
    ok('placement', await svc.from('crew_members').insert({ org_id: orgId, crew_id: crewId, worker_id: personId, valid_from: inDays(0) }));
    ok('roster', await svc.from('work_order_crews').insert({ org_id: orgId, work_order_id: workOrderId, crew_id: crewId, valid_from: inDays(0) }));

    const inside = await page.context().browser()!.newContext({ permissions: ['geolocation'], geolocation: { latitude: -6.2, longitude: 106.8, accuracy: 10 } });
    contexts.push(inside);
    const phone = await inside.newPage();
    await foreman.signIn(phone);
    await phone.goto('/my');
    await expect(phone.getByRole('heading', { name: 'Clock in' })).toBeVisible({ timeout: 20_000 });
    const mine = phone.getByRole('listitem').filter({ hasText: `${run} slab` });
    await mine.getByRole('button', { name: 'Clock in' }).click();
    await expect(mine.getByText(/Clocked in at \d{1,2}:\d{2}/)).toBeVisible({ timeout: 20_000 });

    // The day is attendance, not time: no timesheet line, and the attendance day is not approved.
    const days = need('attendance', await svc.from('attendance_days').select('id, source, approved_at, timesheet_entry_id').eq('work_order_id', workOrderId));
    expect(days).toHaveLength(1);
    expect(days[0].source).toBe('phone_check_in');
    expect(days[0].approved_at).toBeNull();
    expect(days[0].timesheet_entry_id).toBeNull();
    const entries = need('timesheet lines', await svc.from('timesheet_entries').select('id').eq('org_id', orgId));
    expect(entries).toHaveLength(0);

    // Goal: the Project Control Manager reads the work order's cost area and finds no labour cost from the clock-in.
    await pcm.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'cost');
    await expect(page.getByTestId('wo-area-cost')).toBeVisible();
    await expect(page.locator('[data-testid^="cost-total-"]')).toHaveCount(0, { timeout: 20_000 });
  } finally {
    for (const context of contexts) await context.close().catch(() => undefined);
    removeJobOrganization(orgId);
    for (const user of users) await user.remove();
  }
});
