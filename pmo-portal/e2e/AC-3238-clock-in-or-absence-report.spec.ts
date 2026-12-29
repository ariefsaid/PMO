// @e2e-isolation: self-isolated — creates its own disposable organisation with a Foreman login and a Field user login, their workforce records, a project, a work order with no area, a crew and a roster, and removes the organisation and the logins. No shared row is written.
/**
 * #3200, #3238 — a Foreman's phone home shows one state for the day, and only the Foreman's own.
 * #3200: a crew member reported not coming in today. The Foreman did not, so the home offers the Foreman their own report and
 * does not say that the Foreman reported.
 * #3238: the Foreman clocks in, and the home stops offering the absence report. Then, on a day that holds the Foreman's own
 * report and no clock-in, the home offers no Clock in and says why. The Foreman withdraws the report there, and clocks in.
 * Goal oracle: what the home offers after each step, also after a reload, because the state comes from the database.
 */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { clockInWithPhoto, stubCamera } from './support/clockInForm';
import { inDays, ORG_TIMEZONE } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(120_000);
// The case is a phone. The home is one column, so a tall screen keeps every section in view without a scroll.
test.use({ viewport: { width: 390, height: 1400 } });

const REPORT_HEADING = 'Not coming in today?';
const OFFER_REPORT = 'I am not coming in today';
const YOU_REPORTED = 'You told your crew leader you are not coming in today: Another reason.';
const CANNOT_CLOCK_IN = 'You reported not coming in today';

test('a Foreman\'s home shows only the Foreman\'s own absence report, and a day offers a clock-in or a report, never both', async ({ page }) => {
  const svc = serviceClient('AC-3238');
  const run = runId('cio');
  const orgId = need('organisation', await svc.from('organizations').insert({
    name: `${run} organisation`, default_currency: 'USD', default_timezone: ORG_TIMEZONE, built_in_roles_enabled: true,
  }).select('id').single()).id as string;
  const users: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];
  try {
    const foreman = await createJobRoleUser(svc, orgId, 'foreman');
    users.push(foreman);
    const member = await createJobRoleUser(svc, orgId, 'field_user');
    users.push(member);
    const projectId = need('project', await svc.from('projects').insert({
      org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single()).id as string;
    // A work order with no check-in area: a tap is recorded at once and asks for no position.
    const workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: orgId, project_id: projectId, title: `${run} slab`, status: 'Issued', order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id').single()).id as string;
    const crewId = need('crew', await svc.from('crews').insert({
      org_id: orgId, code: `CIO-${run.slice(-8)}`, name: `${run} crew`, kind: 'own', field_controller_id: foreman.id,
    }).select('id').single()).id as string;
    const foremanPerson = need('foreman person', await svc.from('people').insert({ org_id: orgId, kind: 'own', name: `${run} foreman`, profile_id: foreman.id }).select('id').single()).id as string;
    const memberPerson = need('member person', await svc.from('people').insert({ org_id: orgId, kind: 'own', name: `${run} member`, profile_id: member.id }).select('id').single()).id as string;
    for (const person of [foremanPerson, memberPerson]) {
      ok('placement', await svc.from('crew_members').insert({ org_id: orgId, crew_id: crewId, worker_id: person, valid_from: inDays(0) }));
    }
    ok('roster', await svc.from('work_order_crews').insert({ org_id: orgId, work_order_id: workOrderId, crew_id: crewId, valid_from: inDays(0) }));
    // The crew member reported not coming in today. The Foreman leads the crew, so the database lets the Foreman read this report.
    const today = inDays(0);
    ok('member report', await svc.from('absence_reports').insert({
      org_id: orgId, person_id: memberPerson, work_date: today, reason: 'other', reported_by: member.id,
    }));

    await stubCamera(page.context());
    await foreman.signIn(page);
    await page.goto('/my');
    const card = page.getByRole('listitem').filter({ hasText: `${run} slab` });
    const heading = (name: string) => page.getByRole('heading', { name });
    await expect(page.getByRole('region', { name: 'Clock in' })).toBeVisible({ timeout: 20_000 });
    await expect(heading('My crew today')).toBeVisible();

    // 1. #3200: the crew member's report is not the Foreman's. The Foreman has no report, so the home offers one.
    await expect(heading(REPORT_HEADING)).toBeVisible();
    await expect(page.getByRole('button', { name: OFFER_REPORT })).toBeVisible();
    await expect(page.getByText(YOU_REPORTED)).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Clock in' })).toBeEnabled();

    // 2. #3238, clock-in first: the day now holds a clock-in, so the home stops offering the report.
    await clockInWithPhoto(page, card);   // #3237: a tap opens the form; the photo and the slide send
    await expect(card.getByText(/Clocked in at \d{1,2}:\d{2}/)).toBeVisible();
    await expect(heading(REPORT_HEADING)).toHaveCount(0);
    await expect(page.getByRole('button', { name: OFFER_REPORT })).toHaveCount(0);
    // The state is the database's, so a reload shows the same home.
    await page.reload();
    await expect(card.getByText(/Clocked in at \d{1,2}:\d{2}/)).toBeVisible({ timeout: 20_000 });
    await expect(heading(REPORT_HEADING)).toHaveCount(0);
    await expect(page.getByText(/You reported not coming in today/)).toHaveCount(0);

    // 3. #3238, the other order. No screen path leads from a clocked-in day to a report, because the database refuses the second
    //    state. So this run's own clock-in record is removed here, as the cleanup below removes it, to stand on a day with no record.
    //    The check-in goes first: it points at its attendance day.
    ok("remove this run's check-in", await svc.from('phone_check_ins').delete().eq('work_order_id', workOrderId));
    ok("remove this run's clock-in", await svc.from('attendance_days').delete().eq('work_order_id', workOrderId));
    await page.reload();
    await expect(card.getByRole('button', { name: 'Clock in' })).toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: OFFER_REPORT }).click();
    await page.getByRole('button', { name: 'Another reason' }).click();
    await expect(page.getByText(YOU_REPORTED)).toBeVisible();
    // The day now holds the Foreman's report, so the home offers no Clock in and says why.
    await expect(page.getByText(CANNOT_CLOCK_IN)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Clock in/ })).toHaveCount(0);
    await expect(page.getByRole('spinbutton')).toHaveCount(0);   // no hours field on the home
    // The Foreman still sees the work order the crew is rostered on.
    await expect(card.getByText(new RegExp(`${run} crew`))).toBeVisible();
    await page.reload();
    await expect(page.getByText(YOU_REPORTED)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(CANNOT_CLOCK_IN)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Clock in/ })).toHaveCount(0);
    // The database holds the one state: the Foreman's report, and no attendance for the Foreman.
    const foremanDays = await svc.from('attendance_days').select('id').eq('work_order_id', workOrderId).eq('worker_id', foremanPerson);
    expect(foremanDays.data).toEqual([]);
    const foremanReports = await svc.from('absence_reports').select('person_id').eq('org_id', orgId).eq('person_id', foremanPerson).eq('work_date', today);
    expect(foremanReports.data).toEqual([{ person_id: foremanPerson }]);

    // 4. #3238, the way back: the Foreman comes in after all, withdraws the report on the clock-in card, and Clock in is offered.
    await card.getByRole('button', { name: 'Withdraw my report' }).click();
    await expect(card.getByRole('button', { name: 'Clock in' })).toBeEnabled();
    await expect(page.getByText(CANNOT_CLOCK_IN)).toHaveCount(0);
    await expect(page.getByText(YOU_REPORTED)).toHaveCount(0);
    await clockInWithPhoto(page, card);
    await expect(card.getByText(/Clocked in at \d{1,2}:\d{2}/)).toBeVisible();
    await page.reload();
    await expect(card.getByText(/Clocked in at \d{1,2}:\d{2}/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(CANNOT_CLOCK_IN)).toHaveCount(0);
    // The database holds the clock-in and only the crew member's report: the Foreman withdrew nobody else's.
    const daysAfter = await svc.from('attendance_days').select('worker_id').eq('work_order_id', workOrderId);
    expect(daysAfter.data).toEqual([{ worker_id: foremanPerson }]);
    const reportsAfter = await svc.from('absence_reports').select('person_id').eq('org_id', orgId);
    expect(reportsAfter.data).toEqual([{ person_id: memberPerson }]);
  } finally {
    removeJobOrganization(orgId);
    for (const user of users) await user.remove();
  }
});
