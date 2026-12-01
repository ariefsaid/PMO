// @e2e-isolation: self-isolated — owns a site-engineer login, project, two work orders, tasks and incidents.
import { test, expect, type Page } from '@playwright/test';
import { siteRole, siteWorkOrder } from './support/siteRoleJourney';
import { ORG_ID, PM_ID, need } from './support/jobJourney';
import { openWorkOrderArea } from './support/workOrderArea';

/**
 * The seed leaves the Incidents module off (src/lib/features.ts `incidents: false`). Entitle this page
 * only by rewriting the authenticated `org_features` read — the shared org row is never mutated and the
 * route dies with the page (the same fixture pattern as grantM365EntitlementFixture).
 */
async function grantIncidentsModule(page: Page): Promise<void> {
  await page.route('**/rest/v1/org_features*', async (route) => {
    const response = await route.fetch({ maxRetries: 2 });
    if (!response.ok()) {
      await route.fulfill({ response });
      return;
    }
    const rows = (await response.json()) as Array<{ feature_key?: string; enabled?: boolean }>;
    await route.fulfill({
      response,
      json: [...rows.filter((row) => row.feature_key !== 'incidents'), { feature_key: 'incidents', enabled: true }],
    });
  });
}

test('AC-3282 site engineer works SPK Tasks (filter Mine, add task) and Issues (find overdue) via path tabs', async ({ page }) => {
  const actor = await siteRole('planner', 'Engineer');
  const db = actor.db;
  const fixture = await siteWorkOrder(db);
  const must = need('AC-3282');
  const run = fixture.run.slice(0, 8);
  let siblingWoId: string | null = null;

  try {
    const siblingWo = must(
      'sibling work order',
      await db.from('work_orders').insert({
        org_id: ORG_ID,
        project_id: fixture.project,
        title: `Sibling ${run}`,
        status: 'Issued',
        order_value: 500,
        tax_treatment: 'exclusive',
        tax_amount: 0,
      }).select('id').single(),
    );
    siblingWoId = siblingWo.id;

    must(
      'tasks',
      await db.from('tasks').insert([
        { org_id: ORG_ID, project_id: fixture.project, work_order_id: fixture.wo, name: `My SPK task ${run}`, status: 'To Do', assignee_id: actor.id, created_by: PM_ID },
        { org_id: ORG_ID, project_id: fixture.project, work_order_id: fixture.wo, name: `Other SPK task ${run}`, status: 'To Do', assignee_id: PM_ID, created_by: PM_ID },
        { org_id: ORG_ID, project_id: fixture.project, work_order_id: siblingWoId, name: `Sibling SPK task ${run}`, status: 'To Do', assignee_id: actor.id, created_by: PM_ID },
      ]).select('id'),
    );

    must(
      'incidents',
      await db.from('incident_reports').insert([
        {
          org_id: ORG_ID,
          project_id: fixture.project,
          work_order_id: fixture.wo,
          incident_date: '2026-11-01',
          type: `Overdue leak ${run}`,
          severity: 'High',
          status: 'Open',
          due_at: '2020-01-01T00:00:00Z',
          reported_by: PM_ID,
        },
        {
          org_id: ORG_ID,
          project_id: fixture.project,
          work_order_id: fixture.wo,
          incident_date: '2026-11-02',
          type: `Future check ${run}`,
          severity: 'Low',
          status: 'Open',
          due_at: '2099-01-01T00:00:00Z',
          reported_by: PM_ID,
        },
        {
          org_id: ORG_ID,
          project_id: fixture.project,
          work_order_id: siblingWoId,
          incident_date: '2026-11-01',
          type: `Sibling leak ${run}`,
          severity: 'High',
          status: 'Open',
          due_at: '2020-01-01T00:00:00Z',
          reported_by: PM_ID,
        },
      ]).select('id'),
    );

    // Granted BEFORE the first load so the shell's cached feature read already carries the module.
    await grantIncidentsModule(page);
    await actor.login(page);
    await page.goto(`/work-orders/${fixture.wo}`);
    await expect(page.getByTestId('wo-responsible-person')).toBeVisible({ timeout: 30_000 });

    // Open Tasks tab — path segment URL, scoped to this SPK
    await openWorkOrderArea(page, 'tasks');
    await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/tasks`));

    // Engineer defaults to Mine, or can toggle All / Mine
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.getByText(`My SPK task ${run}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(`Other SPK task ${run}`)).toBeVisible();
    await expect(page.getByText(`Sibling SPK task ${run}`)).toBeHidden();

    await page.getByRole('button', { name: 'Mine', exact: true }).click();
    await expect(page.getByText(`My SPK task ${run}`)).toBeVisible();
    await expect(page.getByText(`Other SPK task ${run}`)).toBeHidden();

    // Add a new task from the SPK Tasks tab — defaults to this SPK
    const createdName = `Added on SPK ${run}`;
    await page.getByRole('button', { name: /New task/i }).click();
    await page.getByLabel(/Task name/i).fill(createdName);
    await page.getByRole('button', { name: /Create task/i }).click();
    await page.getByRole('button', { name: 'All', exact: true }).click();
    await expect(page.getByText(createdName)).toBeVisible({ timeout: 20_000 });

    const createdRow = must(
      'created task in DB',
      await db.from('tasks').select('work_order_id').eq('project_id', fixture.project).eq('name', createdName).single(),
    );
    expect(createdRow.work_order_id).toBe(fixture.wo);

    // Open Issues tab — path segment URL, scoped to this SPK, filter to Overdue
    await openWorkOrderArea(page, 'issues');
    await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/issues`));
    await expect(page.getByText(`Overdue leak ${run}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(`Future check ${run}`)).toBeVisible();
    await expect(page.getByText(`Sibling leak ${run}`)).toBeHidden();

    await page.getByRole('button', { name: 'Overdue', exact: true }).click();
    await expect(page.getByText(`Overdue leak ${run}`)).toBeVisible();
    await expect(page.getByText(`Future check ${run}`)).toBeHidden();

    // Legacy hash redirects to canonical path segment
    await page.goto(`/work-orders/${fixture.wo}#wo-billing`);
    await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/billing$`));
  } finally {
    await db.from('incident_reports').delete().eq('project_id', fixture.project);
    await db.from('tasks').delete().eq('project_id', fixture.project);
    if (siblingWoId) await db.from('work_orders').delete().eq('id', siblingWoId);
    await fixture.cleanup();
    await actor.cleanup();
  }
});
