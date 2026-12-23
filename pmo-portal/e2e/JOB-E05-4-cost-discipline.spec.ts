// @e2e-isolation: self-isolated — owns an organisation, project manager, work order, discipline and plan settings.
import { test, expect } from '@playwright/test';
import { need, ok, runId, serviceClient } from './support/jobFixtures';
import { createJobRoleUser, removeJobOrganization } from './support/jobRoleUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(150_000);
test('a project manager switches discipline view, opens plan entry and reads the five plan figures', async ({ page }) => {
  const db = serviceClient('JOB-E05-4');
  const orgId = crypto.randomUUID();
  const run = runId('E054');
  let pm: Awaited<ReturnType<typeof createJobRoleUser>> | undefined;
  try {
    ok('organisation', await db.from('organizations').insert({ id: orgId, name: run, default_currency: 'USD', built_in_roles_enabled: true, performance_indices_enabled: true }));
    ok('revenue plan enabled', await db.from('org_revenue_plan_settings').update({ enabled: true }).eq('org_id', orgId));
    pm = await createJobRoleUser(db, orgId, 'project_manager');
    const project = need('project', await db.from('projects').insert({ org_id: orgId, project_manager_id: pm.id, name: `${run} project`, status: 'Ongoing Project', currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0 }).select('id').single());
    const work = need('work order', await db.from('work_orders').insert({ org_id: orgId, project_id: project.id, title: `${run} work`, status: 'Issued', order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD', start_date: '2026-01-01', end_date: '2026-12-31' }).select('id').single());
    const discipline = need('discipline', await db.from('cost_disciplines').insert({ org_id: orgId, code: run.slice(-18), name: `${run} Civil` }).select('id').single());
    ok('discipline plan', await db.from('work_order_plan_lines').insert({ org_id: orgId, project_id: project.id, work_order_id: work.id, discipline_id: discipline.id, kind: 'direct_budget', value: 500 }));
    ok('revenue plan', await db.from('work_order_revenue_plan').insert({ org_id: orgId, project_id: project.id, work_order_id: work.id, plan_date: '2026-01-05', amount: 100 }));
    await pm.signIn(page);
    await page.goto(`/work-orders/${work.id}`);
    await openWorkOrderArea(page, 'cost');
    const view = page.getByRole('button', { name: /by discipline|per disiplin/i });
    await expect(view).toBeVisible({ timeout: 30_000 });
    await view.click();
    const rows = page.getByTestId('wo-page-pva-disciplines');
    await expect(rows).toContainText(`${run} Civil`);
    await expect(rows).toContainText(/direct|langsung/i);
    await expect(rows).toContainText(/shared|bersama/i);
    await page.getByTestId('wo-page-pva-plan').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const strip = page.getByTestId('wo-plan-figures');
    await expect(strip).toBeVisible();
    await expect(strip.getByTestId(/^wo-plan-figure-/)).toHaveCount(5);
    await expect(strip.getByTestId('wo-plan-figure-revenueToDate')).toContainText(/planned revenue to date|pendapatan rencana s\.d\. kini/i);
    await expect(strip.getByTestId('wo-plan-figure-revenueTotal')).toContainText(/total planned revenue|total rencana pendapatan/i);
    await expect(strip.getByTestId('wo-plan-figure-scheduled')).toContainText(/scheduled work value|nilai kerja terjadwal/i);
    await expect(strip.getByTestId('wo-plan-figure-targetToDate')).toContainText(/daily target to date|target harian s\.d\. kini/i);
    await expect(strip.getByTestId('wo-plan-figure-targetMonth')).toContainText(/daily target this month|target harian bulan ini/i);
    await expect(strip.getByTestId('wo-plan-figure-revenueToDate')).toContainText(/schedule as of|jadwal rencana, per/i);
    await expect(strip.getByTestId('wo-plan-figure-revenueTotal')).toContainText(/entire schedule to completion|seluruh jadwal sampai selesai/i);
    await expect(strip.getByTestId('wo-plan-figure-scheduled')).toContainText(/straight line from start to finish|garis lurus mulai ke selesai/i);
    // No daily target is entered here, so both cards say Unknown and carry no basis that belongs to a value.
    await expect(strip.getByTestId('wo-plan-figure-targetToDate')).toContainText(/unknown|belum diketahui/i);
    await expect(strip.getByTestId('wo-plan-figure-targetMonth')).toContainText(/unknown|belum diketahui/i);
    await expect(page.getByTestId('wo-page-revenue-plan')).toContainText(/planned revenue to date|pendapatan rencana s\.d\. kini/i);
    await expect(page.getByTestId('wo-page-revenue-plan')).toContainText(/total planned revenue|total rencana pendapatan/i);
    await expect(page.getByTestId('wo-page-revenue-plan')).toContainText(/schedule as of|jadwal rencana, per/i);
    await expect(page.getByTestId('wo-page-revenue-plan')).toContainText(/entire schedule to completion|seluruh jadwal sampai selesai/i);
    await expect(page.getByTestId('wo-page-performance')).toContainText(/scheduled work value|nilai kerja terjadwal/i);
    await expect(page.getByTestId('wo-page-performance')).toContainText(/straight line from start to finish|garis lurus mulai ke selesai/i);
    await expect(page.getByTestId('wo-page-daily-target')).toContainText(/daily target to date|target harian s\.d\. kini/i);
    await expect(page.getByTestId('wo-page-daily-target')).toContainText(/daily target this month|target harian bulan ini/i);
    await expect(page.getByTestId('wo-page-daily-target')).toContainText(/this month, daily targets summed|target bulan ini, dijumlah/i);
    await expect(page.getByTestId('wo-page-daily-target')).toContainText(/daily targets in|target harian/i);
  } finally {
    removeJobOrganization(orgId);
    if (pm) await pm.remove();
  }
});
