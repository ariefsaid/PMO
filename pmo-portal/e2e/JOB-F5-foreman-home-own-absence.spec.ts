// @e2e-isolation: self-isolated — creates its own organisation, disposable foreman and field-user light logins, people, project, work order, crew and roster; removes the fixture organisation and logins.
/**
 * JOB-F5 (5.4) — a foreman's phone home shows only the foreman's own absence (#3200). The foreman keeps the crew roster, so
 * they can read a crew member's absence report; the home must still say the foreman has not reported, and once the foreman
 * reports, it shows the foreman's own reason.
 * Goal oracle: the home's "you told your crew leader" line reflects the signed-in foreman's report only.
 */
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { inDays, ORG_TIMEZONE } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';

test.setTimeout(180_000);
test.use({ viewport: { width: 390, height: 844 } });

test('JOB-F5 a foreman home ignores a crew member\'s absence and shows the foreman\'s own report', async ({ page }) => {
  const svc = serviceClient('JOB-F5-absence');
  const run = runId('f5a');
  const orgId = need('organisation', await svc.from('organizations').insert({
    name: `${run} organisation`, default_currency: 'USD', default_timezone: ORG_TIMEZONE, built_in_roles_enabled: true,
  }).select('id').single()).id;
  const users: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];
  try {
    const foreman = await createJobRoleUser(svc, orgId, 'foreman');
    users.push(foreman);
    const fieldUser = await createJobRoleUser(svc, orgId, 'field_user');
    users.push(fieldUser);
    const projectId = need('project', await svc.from('projects').insert({
      org_id: orgId, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    }).select('id').single()).id;
    const workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: orgId, project_id: projectId, title: `${run} slab`, status: 'Issued', order_value: 1000,
      tax_treatment: 'exclusive', tax_amount: 0,
    }).select('id').single()).id;
    // The foreman keeps this crew's roster, so the foreman can read its members' absence reports.
    const crewId = need('crew', await svc.from('crews').insert({
      org_id: orgId, code: `F5A-${run.slice(-8)}`, name: `${run} crew`, kind: 'own', field_controller_id: foreman.id,
    }).select('id').single()).id;
    const personA = need('person A', await svc.from('people').insert({ org_id: orgId, kind: 'own', name: `${run} foreman`, profile_id: foreman.id }).select('id').single()).id;
    const personB = need('person B', await svc.from('people').insert({ org_id: orgId, kind: 'own', name: `${run} worker`, profile_id: fieldUser.id }).select('id').single()).id;
    for (const person of [personA, personB]) {
      ok('placement', await svc.from('crew_members').insert({ org_id: orgId, crew_id: crewId, worker_id: person, valid_from: inDays(-1) }));
    }
    ok('roster', await svc.from('work_order_crews').insert({ org_id: orgId, work_order_id: workOrderId, crew_id: crewId, valid_from: inDays(-1) }));
    // The crew member reported absent today, as their own report_absence call would have written it.
    ok('crew member absence', await svc.from('absence_reports').insert({
      org_id: orgId, person_id: personB, work_date: inDays(0), reason: 'sick', reported_by: fieldUser.id,
    }));

    await foreman.signIn(page);
    await page.goto('/my');
    const section = page.locator('#my-absent');
    await section.scrollIntoViewIfNeeded({ timeout: 20_000 }).catch(() => undefined);
    const open = page.getByTestId('absent-open');
    await open.scrollIntoViewIfNeeded({ timeout: 20_000 });
    await expect(open).toHaveText('I am not coming in today');
    await expect(page.getByTestId('absent-reported')).toHaveCount(0);

    // The foreman reports their own absence: now the home shows the foreman's own reason.
    await open.click();
    await page.getByTestId('absent-other').click();
    await expect(page.getByTestId('absent-reported')).toContainText('Another reason', { timeout: 20_000 });
    await expect(page.getByTestId('absent-open')).toHaveText('Change what I told them');
  } finally {
    removeJobOrganization(orgId);
    for (const user of users) await user.remove();
  }
});
