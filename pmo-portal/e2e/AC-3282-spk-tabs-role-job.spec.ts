// @e2e-isolation: self-isolated — owns a site-engineer login, project, two work orders, tasks and incidents.
import { test, expect, type Page } from '@playwright/test';
import { siteRole, siteWorkOrder } from './support/siteRoleJourney';
import { ORG_ID, PM_ID, need } from './support/jobJourney';
import { openWorkOrderArea } from './support/workOrderArea';

type Actor = Awaited<ReturnType<typeof siteRole>>;
interface SpkWork { actor: Actor; db: Actor['db']; fixture: Awaited<ReturnType<typeof siteWorkOrder>>; siblingWoId: string; run: string }

const must = need('AC-3282');

/** Give `job` a site engineer and an issued work order with a sibling on the same project, then remove all of it. */
async function withSpkWork(job: (work: SpkWork) => Promise<void>) {
  const actor = await siteRole('planner', 'Engineer');
  const db = actor.db;
  const fixture = await siteWorkOrder(db);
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
    siblingWoId = siblingWo.id as string;

    await job({ actor, db, fixture, siblingWoId, run });
  } finally {
    await db.from('incident_reports').delete().eq('project_id', fixture.project);
    await db.from('tasks').delete().eq('project_id', fixture.project);
    if (siblingWoId) await db.from('work_orders').delete().eq('id', siblingWoId);
    await fixture.cleanup();
    await actor.cleanup();
  }
}

async function openWorkOrder(page: Page, { actor, fixture }: SpkWork) {
  await actor.login(page);
  await page.goto(`/work-orders/${fixture.wo}`);
  await expect(page.getByTestId('wo-responsible-person')).toBeVisible({ timeout: 30_000 });
}

test('AC-3282 site engineer works SPK Tasks (filter Mine, add task) via path tabs', async ({ page }) => {
  await withSpkWork(async (work) => {
    const { actor, db, fixture, siblingWoId, run } = work;
    must(
      'tasks',
      await db.from('tasks').insert([
        { org_id: ORG_ID, project_id: fixture.project, work_order_id: fixture.wo, name: `My SPK task ${run}`, status: 'To Do', assignee_id: actor.id, created_by: PM_ID },
        { org_id: ORG_ID, project_id: fixture.project, work_order_id: fixture.wo, name: `Other SPK task ${run}`, status: 'To Do', assignee_id: PM_ID, created_by: PM_ID },
        { org_id: ORG_ID, project_id: fixture.project, work_order_id: siblingWoId, name: `Sibling SPK task ${run}`, status: 'To Do', assignee_id: actor.id, created_by: PM_ID },
      ]).select('id'),
    );

    await openWorkOrder(page, work);

    // Open Tasks tab — path segment URL, scoped to this SPK
    await openWorkOrderArea(page, 'tasks');
    await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/tasks`));

    // Engineer defaults to Mine, or can toggle All / Mine
    await page.getByRole('button', { name: /^All\s*\d*$/ }).click();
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
    await page.getByRole('button', { name: /^All\s*\d*$/ }).click();
    await expect(page.getByRole('button', { name: `Open task ${createdName}`, exact: true })).toBeVisible({ timeout: 20_000 });

    const createdRow = must(
      'created task in DB',
      await db.from('tasks').select('work_order_id').eq('project_id', fixture.project).eq('name', createdName).single(),
    );
    expect(createdRow.work_order_id).toBe(fixture.wo);
  });
});

test('AC-3282 site engineer works SPK Issues (find overdue) via path tabs', async ({ page }) => {
  await withSpkWork(async (work) => {
    const { db, fixture, siblingWoId, run } = work;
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

    await openWorkOrder(page, work);

    // Open Issues tab — path segment URL, scoped to this SPK, filter to Overdue
    await openWorkOrderArea(page, 'issues');
    await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/issues`));
    await expect(page.getByText(`Overdue leak ${run}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(`Future check ${run}`)).toBeVisible();
    await expect(page.getByText(`Sibling leak ${run}`)).toBeHidden();

    await page.getByRole('combobox', { name: 'Filter by status' }).selectOption('Overdue');
    await expect(page.getByText(`Overdue leak ${run}`)).toBeVisible();
    await expect(page.getByText(`Future check ${run}`)).toBeHidden();

    // Legacy hash redirects to canonical path segment
    await page.goto(`/work-orders/${fixture.wo}#wo-billing`);
    await expect(page).toHaveURL(new RegExp(`/work-orders/${fixture.wo}/billing$`));
  });
});
