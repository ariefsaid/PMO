// @e2e-isolation: serial — the safety-records parts only render while the organisation-wide switch is on; the spec sets it for the run and restores the prior value. It owns its work order and every record row, deleted in finally.
// #3125 — the safety officer records a permit to work whose validity runs over several days: a start day and time and an
// end day and time. Goal oracle: the day's permit row shows the recorded multi-day window.
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { ORG_TIMEZONE, inDays } from '../support/jobJourney';
import { roleJobUser } from '../support/roleJobUser';
import { openWorkOrderArea } from '../support/workOrderArea';

test.setTimeout(180_000);

/** "18 Dec" (or "18 Dec 2027" across a year boundary) in the org's own calendar. */
const shownDay = (iso: string) => {
  const date = new Date(`${iso}T00:00:00Z`);
  const dayMonth = new Intl.DateTimeFormat('en-GB', { timeZone: ORG_TIMEZONE, day: 'numeric', month: 'short' }).format(date);
  const year = Number(new Intl.DateTimeFormat('en-GB', { timeZone: ORG_TIMEZONE, year: 'numeric' }).format(date));
  const nowYear = Number(new Intl.DateTimeFormat('en-GB', { timeZone: ORG_TIMEZONE, year: 'numeric' }).format(new Date()));
  return year === nowYear ? dayMonth : `${dayMonth} ${year}`;
};

test('#3125 the safety officer records a permit valid over several days and the window shows', async ({ page }) => {
  const svc = serviceClient('#3125');
  const run = runId('p3125');
  const safetyOfficer = await roleJobUser(svc, 'safety_officer', runId('p3125-so'));
  const permitNumber = `PTW-${run}`;
  const endDay = inDays(3);
  let switchBefore: boolean | null = null;
  let switchTouched = false;
  let projectId = '';
  let workOrderId = '';
  try {
    const org = need('org switch read', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single());
    switchBefore = Boolean(org.safety_records_enabled);
    ok('org switch on', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    switchTouched = true;

    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} scaffold duty`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;

    await safetyOfficer.signIn(page);
    await page.goto(`/work-orders/${workOrderId}`);
    await openWorkOrderArea(page, 'documents');
    const section = page.getByTestId('safety-section');
    await expect(section).toBeVisible({ timeout: 20_000 });
    await section.getByTestId('safety-new-day').click();
    await expect(page).toHaveURL(/\/safety-days\/new\?/, { timeout: 15_000 });

    // The permit's validity starts on the day and ends three calendar days later, each with its own time.
    await page.getByLabel('Permit number').fill(permitNumber);
    await page.getByLabel('Issued by').fill('Site supervisor');
    const endDayField = page.getByRole('textbox', { name: /^Valid to/ });
    await endDayField.fill(endDay);
    await endDayField.blur();
    await page.getByTestId('safety-permit-add').click();
    const row = page.getByTestId('safety-permit-row').filter({ hasText: permitNumber });
    await expect(row).toBeVisible({ timeout: 15_000 });
    await expect(row).toContainText(shownDay(endDay));
    await expect(page).toHaveURL(/\/safety-days\/[0-9a-f-]{36}$/, { timeout: 15_000 });

    // Goal: reopening the day still shows the recorded multi-day window (not silently clipped to the day).
    await page.reload();
    const rowAgain = page.getByTestId('safety-permit-row').filter({ hasText: permitNumber });
    await expect(rowAgain).toBeVisible({ timeout: 20_000 });
    await expect(rowAgain).toContainText(shownDay(endDay));
  } finally {
    if (workOrderId) ok('safety days cleanup', await svc.from('safety_days').delete().eq('work_order_id', workOrderId));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    if (switchTouched) ok('org switch restore', await svc.from('organizations').update({ safety_records_enabled: switchBefore ?? false }).eq('id', ORG_ID));
    await safetyOfficer.cleanup();
  }
});
