// @e2e-isolation: self-isolated — its own organisation, logins, person, work order, attendance and rates; deletes the organisation and its users in finally.
// Labour cost (own rate for every person): Finance gives a person without a login a rate and the approved hours get a price.
import { test, expect, type Page } from '@playwright/test';
import { formatDay } from '../src/lib/format';
import { inDays, serviceClient, need } from './support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(180_000);

const labourCost = async (page: Page, workOrder: string) => {
  await page.goto(`/work-orders/${workOrder}`);
  await openWorkOrderArea(page, 'cost');
  return page.getByTestId('wo-page-pva-labour');
};

test('finance sets an own rate for a person without a login', async ({ page }) => {
  const who = 'own labour rate';
  const db = serviceClient(who);
  const must = need(who);
  const org = must('organisation', await db.from('organizations').insert({
    name: `Own rate ${crypto.randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const finance = await createJobRoleUser(db, org.id, 'finance_manager');
  const [first, last, tooEarly] = [inDays(-20), inDays(-15), inDays(-18)];

  try {
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: 'Piling job', status: 'Ongoing Project', currency: 'USD' }).select('id').single());
    const wo = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: 'Pile cap', status: 'Issued', order_value: 90_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const crew = must('crew', await db.from('crews').insert({ org_id: org.id, code: 'C-1', name: 'Crew one' }).select('id').single());
    must('labour class', await db.from('labour_cost_classes').insert({ org_id: org.id, code: 'site', name: 'Site crew' }).select('id'));
    must('labour switch', await db.from('labour_cost_settings').upsert({ org_id: org.id, enabled: true }).select('org_id'));
    const worker = must('person', await db.from('people').insert({ org_id: org.id, kind: 'own', code: 'K-0088', name: 'Wati Welder' }).select('id').single());
    for (const day of [first, last]) {
      must('approved day', await db.from('attendance_days').insert({
        org_id: org.id, worker_id: worker.id, work_order_id: wo.id, project_id: project.id, crew_id: crew.id, work_date: day, status: 'present', hours: 8, overtime_hours: 0,
        source: 'roster_tick', submitted_at: new Date().toISOString(), approved_at: new Date().toISOString(),
      }).select('id'));
    }

    await finance.signIn(page);
    await page.goto('/administration/labour-cost');
    await expect(page.getByRole('button', { name: '1 person has 16 hours without a rate' })).toBeVisible({ timeout: 30_000 });
    const row = page.getByRole('row').filter({ hasText: 'Wati Welder' });
    await expect(row).toContainText('No login');
    await expect(row).toContainText('16 hours not priced yet');

    // The start date is the first day without a rate, so the rate covers all the hours.
    await row.getByRole('button', { name: 'Set rate for Wati Welder' }).click();
    const form = page.getByRole('dialog', { name: 'New rate' });
    await expect(form.getByLabel(/^Applies from/)).toHaveValue(formatDay(first));
    await expect(form.getByText('Covers 16 hours without a rate')).toBeVisible();
    await form.getByLabel(/^Amount/).fill('100');
    await form.getByRole('button', { name: 'Save rate' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });
    await expect(page.getByRole('button', { name: /without a rate$/ })).toHaveCount(0);
    await expect(row).not.toContainText('not priced yet');
    await expect(row).toContainText('USD 100');

    // 16 hours at 100.
    const block = await labourCost(page, wo.id);
    await expect(block).toContainText('1,600', { timeout: 30_000 });

    // A later rate may not start before the last priced hour: the form names the first allowed date and takes it with one press.
    await page.goto('/administration/labour-cost');
    await page.getByRole('button', { name: 'Open the rates of Wati Welder' }).click();
    const panel = page.getByRole('dialog', { name: /Wati Welder/ });
    await expect(panel.getByTestId('labour-rate-history')).toContainText('Used for 16 hours');
    await panel.getByRole('button', { name: 'New rate' }).click();
    await form.getByLabel(/^Amount/).fill('120');
    await form.getByLabel(/^Applies from/).fill(tooEarly);
    await form.getByRole('button', { name: 'Save rate' }).click();
    await expect(form.getByText(`Hours until ${formatDay(last)} already have a price.`, { exact: false })).toBeVisible({ timeout: 20_000 });
    await expect(form.getByLabel(/^Applies from/)).toBeFocused();
    await form.getByRole('button', { name: `Use ${formatDay(inDays(-14))}` }).click();
    await form.getByRole('button', { name: 'Save rate' }).click();
    await expect(form).toBeHidden({ timeout: 20_000 });
    await expect(panel.getByTestId('labour-rate-history').getByRole('listitem')).toHaveCount(2);
    await expect(panel.getByTestId('labour-rate-history')).toContainText('Used for 16 hours');

    // The new rate priced nothing yet, so it can be archived. The rate that priced the hours can only be ended.
    await panel.getByRole('button', { name: `Actions for the rate from ${formatDay(inDays(-14))}` }).click();
    await page.getByRole('menuitem', { name: 'Archive', exact: true }).click();
    await page.getByRole('button', { name: 'Archive rate' }).click();
    await expect(panel.getByTestId('labour-rate-history').getByRole('listitem')).toHaveCount(1, { timeout: 20_000 });
    await panel.getByRole('button', { name: `Actions for the rate from ${formatDay(first)}` }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['End']);
  } finally {
    removeJobOrganization(org.id);
    await finance.remove();
  }
});

test("finance sees that a vendor's worker has a class and no labour cost", async ({ page }) => {
  const who = 'vendor labour class';
  const db = serviceClient(who);
  const must = need(who);
  const org = must('organisation', await db.from('organizations').insert({
    name: `Vendor class ${crypto.randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const finance = await createJobRoleUser(db, org.id, 'finance_manager');
  try {
    const project = must('project', await db.from('projects').insert({ org_id: org.id, name: 'Piling job', status: 'Ongoing Project', currency: 'USD' }).select('id').single());
    const wo = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: 'Pile cap', status: 'Issued', order_value: 90_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const crew = must('crew', await db.from('crews').insert({ org_id: org.id, code: 'C-1', name: 'Crew one' }).select('id').single());
    const labourClass = must('labour class', await db.from('labour_cost_classes').insert({ org_id: org.id, code: 'site', name: 'Site crew' }).select('id').single());
    must('labour switch', await db.from('labour_cost_settings').upsert({ org_id: org.id, enabled: true }).select('org_id'));
    must('class rate', await db.from('labour_cost_rates').insert({ org_id: org.id, subject_kind: 'class', class_id: labourClass.id, basis: 'hourly', amount: 50, effective_from: inDays(-60) }).select('id'));
    // The same class and the same day for an own worker and for a vendor's worker.
    for (const [kind, code, name] of [['own', 'K-1', 'Own Welder'], ['vendor', 'V-1', 'Vendor Welder']] as const) {
      const worker = must(name, await db.from('people').insert({ org_id: org.id, kind, code, name }).select('id').single());
      must('class of a person', await db.from('labour_class_assignments').insert({ org_id: org.id, worker_id: worker.id, class_id: labourClass.id, effective_from: inDays(-60) }).select('id'));
      must('approved day', await db.from('attendance_days').insert({
        org_id: org.id, worker_id: worker.id, work_order_id: wo.id, project_id: project.id, crew_id: crew.id, work_date: inDays(-15), status: 'present', hours: 8, overtime_hours: 0,
        source: 'roster_tick', submitted_at: new Date().toISOString(), approved_at: new Date().toISOString(),
      }).select('id'));
    }

    await finance.signIn(page);
    await page.goto('/administration/labour-cost');
    await expect(page.getByRole('row').filter({ hasText: 'Own Welder' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Vendor Welder')).toHaveCount(0);

    await page.getByTestId('labour-cost-settings').getByRole('tab', { name: 'Classes', exact: true }).click();
    const classes = page.getByTestId('labour-class-assignments');
    await expect(classes.getByRole('row').filter({ hasText: 'Vendor Welder' })).toContainText('Not priced');
    await expect(classes.getByRole('row').filter({ hasText: 'Own Welder' })).not.toContainText('Not priced');

    // Eight hours at 50 for the own worker only.
    const block = await labourCost(page, wo.id);
    await expect(block).toContainText('400', { timeout: 30_000 });
    await expect(block).not.toContainText('800');
  } finally {
    removeJobOrganization(org.id);
    await finance.remove();
  }
});

test('a project manager does not get to labour cost', async ({ page }) => {
  const db = serviceClient('labour cost access');
  const org = need('labour cost access')('organisation', await db.from('organizations').insert({
    name: `Labour access ${crypto.randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const manager = await createJobRoleUser(db, org.id, 'project_manager');
  try {
    await manager.signIn(page);
    await page.goto('/administration/labour-cost');
    await expect(page.getByText("Administration is an Admin, Executive, or platform Operator area. You don't have access.")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId('administration-panel-labour-cost')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Labour cost', exact: true })).toHaveCount(0);
  } finally {
    removeJobOrganization(org.id);
    await manager.remove();
  }
});
