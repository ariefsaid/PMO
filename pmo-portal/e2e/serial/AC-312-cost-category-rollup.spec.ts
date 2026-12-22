// @e2e-isolation: serial - it maps an organisation-wide cost type (Permits & Fees) to a cost category, which changes every work order's category breakdown; it removes the mapping, its category and its project in afterEach.
/**
 * AC-312 — MP 3.12: an Admin maps a kind of cost to a cost category and reads the work order's cost per category.
 *
 * Journey: the Admin opens Administration › Project setup, maps "Permits & Fees" to the run's own cost category and saves.
 * Then the Admin opens the run's work order, Cost area, and reads the category row with the claim's amount, the
 * Uncategorised row with the other claim's amount, and the Unallocated plan. Goal oracle: the figures are the database's
 * classification of the two approved claims (ruling 9: never a zero row).
 *
 * Fixtures: a project, a work order with a direct budget of 1,000 and a portion of 400 for the category, and two approved
 * expense claims dated tomorrow that name the work order (one Permits & Fees, one with no budget category). A change to a
 * mapped cost type starts tomorrow at the earliest (ruling 6), so tomorrow's claims fall inside the new mapping whether or
 * not the cost type was mapped before. The claims are written as the database owner with triggers off: this journey
 * proves the mapping and the rollup, not the claim workflow.
 */
import { test, expect } from '@playwright/test';
import { signIn } from '../helpers';
import { ORG_ID, PM_ID, ENGINEER_ID, serviceClient, need, sql } from '../support/jobJourney';
import { openWorkOrderArea } from '../support/workOrderArea';

test.setTimeout(150_000);

const COST_TYPE = 'Permits & Fees';
let run = '';
let projectId = '';
let workOrderId = '';
let categoryId = '';

test.afterEach(async () => {
  const db = serviceClient('AC-312');
  if (workOrderId) {
    sql(`set session_replication_role = replica;
      delete from public.expense_posting_erp_mirror where claim_id in (select id from public.expense_claims where work_order_id = '${workOrderId}');
      delete from public.expense_claims where work_order_id = '${workOrderId}';
      delete from public.work_order_plan_lines where work_order_id = '${workOrderId}';
      delete from public.work_orders where id = '${workOrderId}';`);
  }
  await db.from('work_order_cost_category_maps').delete().eq('org_id', ORG_ID).eq('budget_category', COST_TYPE);
  if (categoryId) await db.from('work_order_cost_categories').delete().eq('id', categoryId);
  if (projectId) await db.from('projects').delete().eq('id', projectId);
});

test('AC-312 an Admin maps a kind of cost to a category and reads the work order cost per category', async ({ page }) => {
  const db = serviceClient('AC-312');
  const must = need('AC-312');
  run = `${Date.now()}`.slice(-6);
  const categoryName = `Permits ${run}`;

  // A previous failed run may have left a mapping of this cost type: start from none.
  await db.from('work_order_cost_category_maps').delete().eq('org_id', ORG_ID).eq('budget_category', COST_TYPE);
  categoryId = must('category', await db.from('work_order_cost_categories')
    .insert({ org_id: ORG_ID, code: `P${run}`, name: categoryName }).select('id').single()).id;
  const project = must('project', await db.from('projects').insert({
    org_id: ORG_ID, name: `AC-312 site ${run}`, status: 'Ongoing Project', currency: 'IDR', project_manager_id: PM_ID,
  }).select('id, currency').single());
  projectId = project.id;
  // A work order draws down its project's budget, so it takes the project's currency (read back, never assumed).
  const currency = project.currency;
  workOrderId = must('work order', await db.from('work_orders').insert({
    org_id: ORG_ID, project_id: projectId, title: `AC-312 WO ${run}`, status: 'Issued', order_value: 5000, tax_treatment: 'exclusive', tax_amount: 0,
    currency,
  }).select('id').single()).id;
  sql(`set session_replication_role = replica;
    insert into public.work_order_plan_lines (org_id, project_id, work_order_id, kind, value, category_id) values
      ('${ORG_ID}', '${projectId}', '${workOrderId}', 'direct_budget', 1000, null),
      ('${ORG_ID}', '${projectId}', '${workOrderId}', 'direct_budget', 400, '${categoryId}');
    insert into public.expense_claims (org_id, kind, claimant_id, project_id, work_order_id, budget_category, title, amount, status, claim_number, approved_at, created_at, currency) values
      ('${ORG_ID}', 'claim', '${ENGINEER_ID}', '${projectId}', '${workOrderId}', '${COST_TYPE}', 'AC-312 permit ${run}', 250, 'Approved', 'AC312-A-${run}', now(), now() + interval '1 day', '${currency}'),
      ('${ORG_ID}', 'claim', '${ENGINEER_ID}', '${projectId}', '${workOrderId}', null, 'AC-312 other ${run}', 70, 'Approved', 'AC312-B-${run}', now(), now() + interval '1 day', '${currency}');
    -- The sample organisation reads the ERP ledger: a claim counts once its approval posting is pushed.
    insert into public.expense_posting_erp_mirror (org_id, claim_id, posting, posting_identity, state_stamp, actor_id, push_state, pushed_at)
      select org_id, id, 'approval', id || ':approval', now(), '${PM_ID}', 'pushed', now()
        from public.expense_claims where work_order_id = '${workOrderId}';`);

  await signIn(page, 'admin@acme.test');
  await page.goto('/administration/projects#projects-numbering');
  const mapping = page.getByTestId('cost-category-mapping');
  await expect(mapping).toBeVisible({ timeout: 30_000 });
  await mapping.getByRole('button', { name: `Change ${COST_TYPE}` }).click();
  const form = page.getByRole('dialog', { name: `Map ${COST_TYPE}` });
  await form.getByLabel('Cost category').selectOption({ label: categoryName });
  await form.getByRole('button', { name: 'Save mapping' }).click();
  await expect(form).toBeHidden();
  await expect(mapping.getByTestId(`cost-category-mapping-budget:${COST_TYPE}`)).toContainText(categoryName);

  await page.goto(`/work-orders/${workOrderId}`);
  await openWorkOrderArea(page, 'cost');
  const category = page.getByTestId(`wo-category-${categoryId}`);
  await expect(category).toBeVisible({ timeout: 30_000 });
  await expect(category).toContainText(categoryName);
  await expect(category).toContainText('250');
  await expect(category).toContainText('400');
  await expect(page.getByTestId('wo-category-unclassified')).toContainText('Uncategorised');
  await expect(page.getByTestId('wo-category-unclassified')).toContainText('70');
  await expect(page.getByTestId('wo-category-unallocated')).toContainText('Unallocated');
  await expect(page.getByTestId('wo-category-unallocated')).toContainText('600');
});
