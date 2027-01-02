// @e2e-isolation: serial - it starts an organisation-wide cost setting. The organisation is its own, has no accounting system, and is deleted with the setting in finally.
// An Admin opens the setting "Count labour in project cost", sees the effect on the project and confirms it. A Project
// Manager then reads the new Labor figure on the project budget, and the work order's labour cost is the same amount.
import { test, expect } from '@playwright/test';
import { formatTableMoney } from '../../src/lib/format';
import { inDays, need, orgToday, serviceClient } from '../support/jobJourney';
import { createJobRoleUser, removeJobOrganization } from '../support/jobRoleUser';
import { managedProject } from '../support/managedProject';
import { openWorkOrderArea } from '../support/workOrderArea';

test.setTimeout(180_000);

test('an Admin counts labour in project cost, and the Project Manager reads the same amount on the budget and the work order', async ({ page }) => {
  const db = serviceClient('JOB-LCP');
  const must = need('JOB-LCP');
  const org = must('organisation', await db.from('organizations').insert({
    name: `Labour in project cost ${crypto.randomUUID()}`, default_currency: 'USD', built_in_roles_enabled: true,
  }).select('id').single());
  const users: Awaited<ReturnType<typeof createJobRoleUser>>[] = [];
  const user = async (role: string) => { const created = await createJobRoleUser(db, org.id, role); users.push(created); return created; };
  const money = (amount: string) => formatTableMoney(amount, 'USD') ?? 'unformattable';
  const day = orgToday();
  const week = inDays(-((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

  try {
    const admin = await user('administrator');
    const manager = await user('project_manager');
    const engineer = await user('engineer');
    const project = must('project', await db.from('projects').insert(managedProject(manager.id, {
      org_id: org.id, name: 'Piling job', status: 'Ongoing Project', currency: 'USD',
    })).select('id').single());
    const workOrder = must('work order', await db.from('work_orders').insert({
      org_id: org.id, project_id: project.id, title: 'Pile cap', status: 'Issued', order_value: 9_000_000,
      tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single());
    const version = must('budget', await db.from('budget_versions').insert({
      org_id: org.id, project_id: project.id, name: 'Approved', version: 1, status: 'Draft', currency: 'USD',
    }).select('id').single());
    must('Labor budget', await db.from('budget_line_items').insert({
      org_id: org.id, budget_version_id: version.id, category: 'Labor', description: 'Labor', budgeted_amount: 5_000_000,
    }).select('id'));
    must('active budget', await db.from('budget_versions').update({ status: 'Active' }).eq('id', version.id).select('id'));
    must('cost in money', await db.from('labour_cost_settings').upsert({ org_id: org.id, enabled: true }).select('org_id'));
    const labourClass = must('labour class', await db.from('labour_cost_classes').insert({ org_id: org.id, code: 'site', name: 'Site crew' }).select('id').single());
    // Eight approved hours at 100,000 an hour: 800,000.
    must('rate', await db.from('labour_cost_rates').insert({
      org_id: org.id, subject_kind: 'person', person_id: engineer.id, class_id: labourClass.id, basis: 'hourly', amount: 100_000,
      overtime_multiplier: 1, day_hours: 8, month_hours: 173, effective_from: inDays(-60),
    }).select('id'));
    const sheet = must('timesheet', await db.from('timesheets').insert({ org_id: org.id, user_id: engineer.id, week_start_date: week, status: 'Draft' }).select('id').single());
    must('eight hours', await db.from('timesheet_entries').insert({ org_id: org.id, timesheet_id: sheet.id, project_id: project.id, work_order_id: workOrder.id, entry_date: day, hours: 8 }).select('id'));
    must('submitted hours', await db.from('timesheets').update({ status: 'Submitted', submitted_at: new Date().toISOString() }).eq('id', sheet.id).select('id'));
    must('approved hours', await db.from('timesheets').update({ status: 'Approved', approved_by: manager.id, approved_at: new Date().toISOString() }).eq('id', sheet.id).select('id'));

    await admin.signIn(page);
    await page.goto('/administration/labour-cost?tab=settings');
    await expect(page.getByText('Not counted yet')).toBeVisible({ timeout: 30_000 });
    const from = page.getByRole('textbox', { name: /Count hours from/ });
    await from.fill(inDays(-30));
    await from.press('Tab');
    await page.getByRole('button', { name: 'See the effect on projects' }).click();

    const effect = page.getByTestId('count-labour-effect');
    const row = effect.getByRole('table', { name: 'Effect on each project' }).getByRole('row').filter({ hasText: 'Piling job' });
    await expect(row).toContainText(`+${money('800000')}`, { timeout: 30_000 });
    await expect(row).toContainText(money('4200000')); // 5,000,000 of budget less 800,000
    await expect(effect.getByText(/^No paid purchases or claims in Labor since/)).toBeVisible();
    await effect.getByRole('button', { name: 'Count labour in 1 project' }).click();
    await expect(page.getByText(/^Counted since/)).toBeVisible({ timeout: 30_000 });

    await manager.signIn(page);
    await page.goto(`/projects/${project.id}/budget`);
    await page.getByRole('button', { name: 'Open Labor budget details' }).click({ timeout: 30_000 });
    await expect(page.getByRole('dialog', { name: 'Labor' }).getByText(money('800000')).first()).toBeVisible();

    await page.goto(`/work-orders/${workOrder.id}`);
    await openWorkOrderArea(page, 'cost');
    await expect(page.getByRole('table', { name: 'Labour cost by class' })).toContainText(money('800000'), { timeout: 30_000 });
  } finally {
    removeJobOrganization(org.id);
    for (const created of users.reverse()) await created.remove();
  }
});
