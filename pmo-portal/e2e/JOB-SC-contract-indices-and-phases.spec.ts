// @e2e-isolation: self-isolated — owns its project, work orders, contract line, validated report, equipment cost and job-role logins; deletes them in finally; no organisation setting changes (performance indices are on by default for the org).
// Scope 3.1.21 / 3.1.22 on screen as the job roles. 3.1.21: the project control manager reads CPI and SPI on the work order and on the project's work-order list.
// 3.1.22: a project manager plans lump-sum phases with weights and one manual progress figure; the weighted delivery progress and each phase's share read on the project.
import { test, expect } from '@playwright/test';
import { cleanupAll, cleanupEquipment, equipmentCost, need, ok, ORG_ID, runId, serviceClient, type EquipmentCostFixture } from './support/jobFixtures';
import { ENGINEER_ID } from './support/jobJourney';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';
import { openWorkOrderArea } from './support/workOrderArea';

test.setTimeout(150_000);

test('JOB-SC-3.1.21 project control manager reads CPI and SPI beside the work order cost: earned 500 of 1,000 planned for 400 spent', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.1.21');
  const run = runId('sc321');
  const pcm = await roleJobUser(svc, 'project_control_manager', `${run}-pcm`);
  const pm = await roleJobUser(svc, 'project_manager', `${run}-pm`);
  let projectId = ''; let woId = ''; let fx: EquipmentCostFixture | undefined;
  try {
    projectId = need('project', await svc.from('projects').insert(managedProject(pm.id, { org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' })).select('id').single()).id;
    woId = crypto.randomUUID();
    // The work order ran 1-10 January, so by now all of it is planned: planned value is the whole 1,000.
    ok('work order', await svc.from('work_orders').insert({
      id: woId, org_id: ORG_ID, project_id: projectId, title: `${run} mainline`, status: 'Issued', wo_number: `WO-${run.slice(-8)}`,
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD', start_date: '2026-01-01', end_date: '2026-01-10',
    }));
    const boq = need('contract line', await svc.from('boq_items').insert({ org_id: ORG_ID, project_id: projectId, item_code: `L-${run.slice(-6)}`, description: 'Line work', unit: 'm', quantity: 1000, rate: 1 }).select('id').single()).id;
    const line = need('wo line', await svc.from('work_order_lines').insert({ org_id: ORG_ID, work_order_id: woId, boq_item_id: boq, quantity: 1000 }).select('id').single()).id;
    const nowIso = new Date().toISOString();
    const report = need('report', await svc.from('daily_site_reports').insert({
      org_id: ORG_ID, project_id: projectId, work_order_id: woId, work_date: '2026-01-05', status: 'validated', author_id: ENGINEER_ID,
      submitted_at: nowIso, validated_by: pm.id, validated_at: nowIso,
    }).select('id').single()).id;
    ok('progress', await svc.from('dsr_progress_lines').insert({
      org_id: ORG_ID, report_id: report, position: 1, work_order_line_id: line, quantity: 500, unit: 'm',
      frozen_rate: 1, frozen_rate_source: 'contract', frozen_amount: 500, frozen_at: nowIso,
    }));
    // Spent 400: 200 machine hours (ten days of 20) at 2 an hour, approved in January.
    fx = await equipmentCost(svc, run, projectId, 2, Array.from({ length: 10 }, (_, i) => ({ woId, day: `2026-01-${String(5 + i).padStart(2, '0')}`, hours: 20 })));

    await pcm.signIn(page);
    await page.goto(`/work-orders/${woId}`);
    await openWorkOrderArea(page, 'cost');
    const panel = page.getByTestId('wo-page-performance');
    await expect(panel).toBeVisible({ timeout: 30_000 });
    await expect(panel.getByTestId('wo-page-performance-cpi-value')).toHaveText('1.25'); // earned 500 / spent 400
    await expect(panel.getByTestId('wo-page-performance-spi-value')).toHaveText('0.50'); // earned 500 / planned 1,000
    await expect(panel.getByTestId('wo-page-performance-spi-reading')).toHaveText('Behind plan');
    await expect(panel.getByTestId('wo-page-performance-cpi-reading')).toHaveText('Earned value exceeds actual cost');

    // The same two figures sit beside the project's S-curve on the project page.
    await page.goto(`/projects/${projectId}/orders`);
    const project = page.getByTestId('project-performance');
    await expect(project).toBeVisible({ timeout: 30_000 });
    await expect(project).toContainText('1.25');
    await expect(project).toContainText('0.50');
  } finally {
    await cleanupEquipment(svc, fx);
    const reports = projectId ? (await svc.from('daily_site_reports').select('id').eq('project_id', projectId)).data?.map((r) => r.id as string) ?? [] : [];
    await cleanupAll(svc, [
      ['dsr_progress_lines', 'report_id', reports], ['daily_site_reports', 'id', reports],
      ['work_order_lines', 'work_order_id', woId ? [woId] : []], ['boq_items', 'project_id', projectId ? [projectId] : []],
      ['work_orders', 'id', woId ? [woId] : []], ['projects', 'id', projectId ? [projectId] : []],
    ]);
    await pcm.cleanup(); await pm.cleanup();
  }
});

test('JOB-SC-3.1.22 project manager plans lump-sum phases with weights and a manual progress figure and reads the weighted delivery progress', async ({ page }) => {
  const svc = serviceClient('JOB-SC-3.1.22');
  const run = runId('sc322');
  const pm = await roleJobUser(svc, 'project_manager', `${run}-pm`);
  let projectId = '';
  try {
    projectId = need('project', await svc.from('projects').insert(managedProject(pm.id, { org_id: ORG_ID, name: `${run} lump sum`, status: 'Ongoing Project', currency: 'USD' })).select('id').single()).id;
    await pm.signIn(page);
    await page.goto(`/projects/${projectId}`);
    const timeline = page.getByRole('region', { name: 'Phase timeline' });
    await expect(timeline).toBeVisible({ timeout: 30_000 });
    await timeline.getByRole('button', { name: 'Update phases', exact: true }).click();
    await page.getByRole('button', { name: 'Plan delivery phases', exact: true }).click();
    // Phase A carries three quarters of the lump sum and a manual progress of 50%.
    let dialog = page.getByRole('dialog');
    await dialog.getByLabel(/phase name/i).fill(`${run} Fabrication`);
    await dialog.getByLabel(/relative weight/i).fill('3');
    await dialog.getByRole('button', { name: /create phase/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
    // Phase B carries the last quarter, no progress yet.
    await timeline.getByRole('button', { name: 'Update phases', exact: true }).click();
    await page.getByRole('button', { name: /add phase/i }).first().click();
    dialog = page.getByRole('dialog');
    await dialog.getByLabel(/phase name/i).fill(`${run} Installation`);
    await dialog.getByLabel(/relative weight/i).fill('1');
    await dialog.getByRole('button', { name: /create phase/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });
    // The manual progress figure is set after the phase exists: edit Fabrication and type the override.
    await timeline.getByRole('button', { name: 'Update phases', exact: true }).click();
    await page.getByRole('button', { name: /edit phase/i }).first().click();
    dialog = page.getByRole('dialog');
    await expect(dialog.getByLabel(/phase name/i)).toHaveValue(`${run} Fabrication`);
    await dialog.getByLabel(/progress override/i).fill('50');
    await dialog.getByRole('button', { name: /save phase/i }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 15_000 });

    await expect(timeline.getByRole('progressbar', { name: `${run} Fabrication 50% complete` })).toBeVisible({ timeout: 20_000 });
    await expect(timeline.getByRole('progressbar', { name: `${run} Installation 0% complete` })).toBeVisible();
    await expect(timeline).toContainText('75% of project');
    await expect(timeline).toContainText('25% of project');
    // (3 x 50% + 1 x 0%) / 4 = 37.5%, shown to the whole percent
    await expect(page.getByTestId('milestone-summary')).toContainText('38%');
  } finally {
    await cleanupAll(svc, [['project_milestones', 'project_id', projectId ? [projectId] : []], ['projects', 'id', projectId ? [projectId] : []]]);
    await pm.cleanup();
  }
});
