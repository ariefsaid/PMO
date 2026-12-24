// @e2e-isolation: self-isolated — creates its own disposable site supervisor and field-user logins, people, project, work order with an area, crew, placements and roster; removes every row (and the uploaded photo) by its exact id. The position is mocked through the browser context, and the camera is a canvas stream.
/**
 * AC-3237 — the field user takes a photo, slides and is clocked in; the crew leader then sees them present with the hours still to enter.
 * Goal oracle: a clock-in proves presence only. The roster reads the person as present, marked "Clocked in, hours not entered", with a blank
 * hours field, and saving the roster gives the day its hours.
 */
import { test, expect, type BrowserContext } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { jobRoleUser } from './support/jobRole';
import { orgDay } from './support/orgDay';
import { clockInWithPhoto, stubCamera } from './support/clockInForm';

test.setTimeout(240_000);

test('AC-3237 a clock-in with a photo reads present on the roster with hours to enter, and saving gives the day its hours', async ({ page }) => {
  const svc = serviceClient('AC-3237');
  const run = runId('3237');
  const leader = await jobRoleUser({ service: svc, jobRole: 'site_supervisor', run: runId('3237-ss') });
  const worker = await jobRoleUser({ service: svc, jobRole: 'field_user', run: runId('3237-fu') });
  let projectId = ''; let workOrderId = ''; let crewId = ''; let personId = '';
  const contexts: BrowserContext[] = [];
  try {
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} slab`, status: 'Issued', order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0,
      area_lat: -6.2, area_lng: 106.8, area_radius_m: 150,
    }).select('id').single()).id;
    crewId = need('crew', await svc.from('crews').insert({ org_id: ORG_ID, code: `P3-${run.slice(-8)}`, name: `${run} crew`, kind: 'own', field_controller_id: leader.id }).select('id').single()).id;
    personId = need('person', await svc.from('people').insert({ org_id: ORG_ID, kind: 'own', name: `${run} Ana`, profile_id: worker.id }).select('id').single()).id;
    ok('placement', await svc.from('crew_members').insert({ org_id: ORG_ID, crew_id: crewId, worker_id: personId, valid_from: await orgDay() }));
    ok('roster', await svc.from('work_order_crews').insert({ org_id: ORG_ID, work_order_id: workOrderId, crew_id: crewId, valid_from: await orgDay() }));

    // 1. The field user, inside the area: photo, slide, clocked in with the time.
    const inside = await page.context().browser()!.newContext({ permissions: ['geolocation'], geolocation: { latitude: -6.2, longitude: 106.8, accuracy: 10 } });
    contexts.push(inside);
    await stubCamera(inside);
    const phone = await inside.newPage();
    await worker.signIn(phone);
    await phone.goto('/my');
    const mine = phone.getByRole('listitem').filter({ hasText: `${run} slab` });
    await clockInWithPhoto(phone, mine);
    await expect(mine.getByText(/Clocked in at \d{1,2}:\d{2}/)).toBeVisible({ timeout: 20_000 });
    const day = need('attendance day', await svc.from('attendance_days').select('status, hours, source, tick_hours, phone_hours').eq('work_order_id', workOrderId).eq('worker_id', personId));
    expect(day).toEqual([{ status: 'present', hours: 0, source: 'phone_check_in', tick_hours: null, phone_hours: null }]);
    const checkIn = need('check-in', await svc.from('phone_check_ins').select('photo_path').eq('work_order_id', workOrderId));
    expect(checkIn[0].photo_path).toMatch(/\.jpg$/);

    // 2. The crew leader opens the roster: present, marked, hours blank; saving gives the day its hours.
    await leader.signIn(page);
    await page.goto(`/crews?view=attendance&wo=${workOrderId}`);
    const row = page.getByRole('row', { name: new RegExp(`${run} Ana`) });
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row.getByRole('combobox')).toHaveValue('present');
    await expect(row.getByText('Clocked in, hours not entered')).toBeVisible();
    await expect(row.getByRole('textbox', { name: /Hours for/ })).toHaveValue('');
    await page.getByRole('button', { name: 'Save attendance' }).click();
    await expect(page.getByText('Attendance saved').first()).toBeVisible({ timeout: 15_000 });
    await expect.poll(async () => (await svc.from('attendance_days').select('tick_hours').eq('work_order_id', workOrderId).eq('worker_id', personId)).data?.[0]?.tick_hours).toBe(8);
  } finally {
    for (const context of contexts) await context.close().catch(() => undefined);
    const photos = workOrderId ? (await svc.from('phone_check_ins').select('photo_path').eq('work_order_id', workOrderId)).data ?? [] : [];
    const paths = photos.map((p) => p.photo_path).filter((p): p is string => Boolean(p));
    if (paths.length > 0) await svc.storage.from('checkin-photos').remove(paths);
    if (workOrderId) ok('check-ins cleanup', await svc.from('phone_check_ins').delete().eq('work_order_id', workOrderId));
    if (workOrderId) ok('attendance cleanup', await svc.from('attendance_days').delete().eq('work_order_id', workOrderId));
    if (crewId) ok('roster cleanup', await svc.from('work_order_crews').delete().eq('crew_id', crewId));
    if (crewId) ok('placement cleanup', await svc.from('crew_members').delete().eq('crew_id', crewId));
    if (personId) ok('person cleanup', await svc.from('people').delete().eq('id', personId));
    if (crewId) ok('crew cleanup', await svc.from('crews').delete().eq('id', crewId));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    await worker.cleanup(); await leader.cleanup();
  }
});
