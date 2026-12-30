// @e2e-isolation: self-isolated — owns an organisation, its Project Control Manager, work order and revenue plan.
// #3873: the Project Control Manager compares today's revenue with today's target on the Cost and plan tab, before the cost tables.
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { ORG_TIMEZONE, orgToday } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { waitForFonts } from './helpers';
import { openWorkOrderArea } from './support/workOrderArea';
import { formatTableMoney } from '../src/lib/format';

test.setTimeout(150_000);
test.use({ viewport: { width: 1280, height: 720 } });

test('JOB-3873 the Project Control Manager reads the target of the day before the cost tables', async ({ page }) => {
  const db = serviceClient('JOB-3873');
  const orgId = crypto.randomUUID();
  const run = runId('J3873');
  let actor: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, default_currency: 'USD', default_timezone: ORG_TIMEZONE, built_in_roles_enabled: true }));
    ok('revenue plan enabled', await db.from('org_revenue_plan_settings').update({ enabled: true }).eq('org_id', orgId));
    actor = await createJobRoleUser(db, orgId, 'project_control_manager');
    const project = need('project', await db.from('projects').insert({ org_id: orgId, project_manager_id: actor.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single());
    const work = need('work order', await db.from('work_orders').insert({ org_id: orgId, project_id: project.id, title: `${run} work`, status: 'Issued', order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }).select('id').single());
    ok('cost plan', await db.from('work_order_plan_lines').insert({ org_id: orgId, project_id: project.id, work_order_id: work.id, kind: 'direct_budget', value: 500 }));
    ok('target of the day', await db.from('work_order_revenue_plan').insert({ org_id: orgId, project_id: project.id, work_order_id: work.id, plan_date: orgToday(), amount: 120 }));

    await actor.signIn(page);
    await page.goto(`/work-orders/${work.id}`);
    await openWorkOrderArea(page, 'cost');

    // The day in words: 120 was the target and nothing is recorded yet.
    const strip = page.getByTestId('wo-plan-figures');
    const today = strip.getByTestId('wo-daily-today');
    await expect(today).toContainText(`${formatTableMoney('120.00', 'USD')} behind target`, { timeout: 30_000 });
    const card = page.getByTestId('wo-page-daily-target');
    await expect(card).toBeVisible();
    // Both sit above the cost tables, so nobody scrolls past them.
    const tables = page.getByRole('region', { name: 'Cost by category' });
    await expect(tables).toBeVisible();
    await waitForFonts(page);
    await expect.poll(async () => {
      const [stripBox, cardBox, tablesBox] = await Promise.all([strip.boundingBox(), card.boundingBox(), tables.boundingBox()]);
      return Boolean(stripBox && cardBox && tablesBox && stripBox.y < cardBox.y && cardBox.y < tablesBox.y);
    }).toBe(true);
  } finally {
    removeJobOrganization(orgId);
    if (actor) await actor.remove();
  }
});
