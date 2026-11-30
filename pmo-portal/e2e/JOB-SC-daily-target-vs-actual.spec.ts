// @e2e-isolation: self-isolated — owns its project, work order, plan rows, validated report and project control manager login; deletes them in finally; no organisation setting changes (revenue plan and daily target are on by default for the org).
// Scope 3.2.11 on screen as the job role: the project control manager reads the daily target against the validated actual for a finished month,
// the month to date and the projection, on the work order's cost area. The planner's entry of targets is JOB-SR-target-entry; here the targets are in place.
import { test, expect } from '@playwright/test';
import { cleanupAll, need, ok, ORG_ID, runId, serviceClient } from './support/jobFixtures';
import { ENGINEER_ID, orgToday } from './support/jobJourney';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(150_000);

/** The first Tuesday of last month on the organisation's calendar, and the Wednesday after it (both working days). */
function lastMonthTueWed() {
  const [y, m] = orgToday().split('-').map(Number);
  const first = new Date(Date.UTC(m === 1 ? y - 1 : y, m === 1 ? 11 : m - 2, 1));
  while (first.getUTCDay() !== 2) first.setUTCDate(first.getUTCDate() + 1);
  const tue = first.toISOString().slice(0, 10);
  first.setUTCDate(first.getUTCDate() + 1);
  return { tue, wed: first.toISOString().slice(0, 10), month: tue.slice(0, 7) };
}

test('JOB-SC-3.2.11 project control manager reads target against actual per day and for the month, last month: 2,000 targeted, 600 earned', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.2.11');
  const run = runId('sc3211');
  const pcm = await roleJobUser(svc, 'project_control_manager', `${run}-pcm`);
  const pm = await roleJobUser(svc, 'project_manager', `${run}-pm`);
  const { tue, wed } = lastMonthTueWed();
  let projectId = ''; let woId = '';
  try {
    projectId = need('project', await svc.from('projects').insert(managedProject(pm.id, { org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' })).select('id').single()).id;
    woId = crypto.randomUUID();
    ok('work order', await svc.from('work_orders').insert({
      id: woId, org_id: ORG_ID, project_id: projectId, title: `${run} mainline`, status: 'Issued', wo_number: `WO-${run.slice(-8)}`,
      issued_at: new Date().toISOString(), order_value: 100_000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }));
    const boq = need('line', await svc.from('boq_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `L-${run.slice(-6)}`, description: 'Line work', unit: 'm', quantity: 1000, rate: 10 }).select('id').single()).id;
    const line = need('wo line', await svc.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: woId, boq_item_id: boq, quantity: 1000 }).select('id').single()).id;
    // The planner's targets: 1,000 on each of two days.
    ok('targets', await svc.from('work_order_revenue_plan').insert([
      { org_id: ORG_ID, project_id: projectId, work_order_id: woId, plan_date: tue, amount: 1000, source: 'date' },
      { org_id: ORG_ID, project_id: projectId, work_order_id: woId, plan_date: wed, amount: 1000, source: 'date' },
    ]));
    // Validated progress on the first day: 60 m at 10 = 600.
    const nowIso = new Date().toISOString();
    const report = need('report', await svc.from('daily_site_reports').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: woId, work_date: tue, status: 'validated', author_id: ENGINEER_ID,
      submitted_at: nowIso, validated_by: pm.id, validated_at: nowIso,
    }).select('id').single()).id;
    ok('progress', await svc.from('dsr_progress_lines').insert({
      org_id: ORG_ID, report_id: report, position: 1, work_order_line_id: line, quantity: 60, unit: 'm',
      frozen_rate: 10, frozen_rate_source: 'contract', frozen_amount: 600, frozen_at: nowIso,
    }));

    await pcm.signIn(page);
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'cost');
    const view = page.getByTestId('wo-page-daily-target');
    await expect(view).toBeVisible({ timeout: 30_000 });
    await view.getByRole('button', { name: 'Previous month' }).click();
    // The month is over: the target to date is the whole 2,000, and 600 was earned.
    await expect(view.getByTestId('wo-daily-mtd-target')).toHaveText(/2,000/, { timeout: 20_000 });
    const day1 = view.getByTestId(`wo-daily-row-${tue}`);
    await expect(day1).toContainText('1,000'); // target
    await expect(day1).toContainText('600'); // actual
    await expect(day1).toContainText('400 behind target');
    await expect(view.getByTestId(`wo-daily-row-${wed}`)).toContainText('1,000 behind target'); // nothing earned on the second day
    await expect(view.getByTestId('wo-daily-projection')).toBeVisible();
  } finally {
    const reports = projectId ? (await svc.from('daily_site_reports').select('id').eq('project_id', projectId)).data?.map((r) => r.id as string) ?? [] : [];
    await cleanupAll(svc, [
      ['dsr_progress_lines', 'report_id', reports], ['daily_site_reports', 'id', reports],
      ['work_order_revenue_plan', 'work_order_id', woId ? [woId] : []], ['work_order_lines', 'work_order_id', woId ? [woId] : []],
      ['boq_items', 'project_id', projectId ? [projectId] : []], ['work_orders', 'id', woId ? [woId] : []], ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await pcm.cleanup(); await pm.cleanup();
  }
});
