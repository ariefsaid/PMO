// @e2e-isolation: self-isolated — creates its own disposable site supervisor login, a controllerless crew and a tool line per run, and deletes all owned rows in finally.
/**
 * JOB-3101 — the site supervisor follows the replacement of a tool they reported.
 * The supervisor reports a lost tool for a crew that names no field controller. The open report on the same screen then
 * shows the replacement task the report opened, with its status.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { visibleToast, exactly } from './helpers';

test.setTimeout(180_000);

test('JOB-3101 the site supervisor sees the replacement task and its status on the reported tool', async ({ page }) => {
  const svc = serviceClient('JOB-3101');
  const run = runId('t3101');
  const supervisor = await roleJobUser(svc, 'site_supervisor', runId('t3101-ss'));
  let crewId = '';
  let lineId = '';
  try {
    const crew = need('crew', await svc.from('crews').insert({
      org_id: ORG_ID, code: `TR${run.slice(0, 6)}`, name: `${run} ground crew`, field_controller_id: null,
    }).select('id').single());
    crewId = crew.id;
    const line = need('tool line', await svc.from('crew_tool_lines').insert({
      org_id: ORG_ID, crew_id: crewId, name: `${run} hammer`, held_qty: 3,
    }).select('id').single());
    lineId = line.id;

    // 1. Goal: the site supervisor — no named controller, no Admin setup — reports the tool.
    await supervisor.signIn(page);
    await page.goto('/crews?view=tools');
    // The shared Crew control is a searchable combobox.
    // The page may already show this crew (the supervisor's only one), so the pick is checked by the chip, not by a change.
    const crewPicker = page.getByRole('combobox', { name: 'Crew', exact: true });
    await crewPicker.click();
    await page.getByRole('combobox', { name: /^(search|cari) /i }).fill(run);
    await page.getByRole('listbox').getByRole('option', { name: exactly(`${run} ground crew`) }).click();
    await expect(crewPicker).toContainText(`${run} ground crew`);
    const toolRow = page.getByRole('row', { name: new RegExp(`${run} hammer`) });
    await expect(toolRow).toBeVisible({ timeout: 20_000 });
    await toolRow.getByRole('button', { name: 'Report a problem' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('What happened').selectOption({ label: 'Lost' });
    await sheet.getByLabel(/^Quantity/).fill('1');
    await sheet.getByLabel(/^Note/).fill('Not returned from the site store');
    await sheet.getByRole('button', { name: 'Send report' }).click();
    await expect(visibleToast(page, 'Reported. The equipment coordinator has a task.')).toBeVisible({ timeout: 15_000 });

    // 2. The open report shows the replacement task and its status, so the supervisor can follow it.
    const reportRow = page.getByRole('row', { name: new RegExp(`${run} hammer x1`) });
    await expect(reportRow).toBeVisible({ timeout: 15_000 });
    await expect(reportRow).toContainText('Replace: ');
    await expect(reportRow).toContainText('To do');
  } finally {
    // Reporting a tool opens a task for the equipment coordinator (it references the report): the tasks go first.
    // Each step is contained, so nothing throws past the finally.
    const step = async (name: string, fn: () => Promise<void>) => {
      try { await fn(); } catch (err) { console.error(`JOB-3101 ${name} failed:`, err); }
    };
    if (lineId) {
      await step('tool report tasks cleanup', async () => {
        const reports = await svc.from('crew_tool_reports').select('id').eq('line_id', lineId);
        ok('tool reports read', reports);
        const ids = (reports.data ?? []).map((r) => r.id as string);
        if (ids.length > 0) ok('tool report tasks cleanup', await svc.from('tasks').delete().in('crew_tool_report_id', ids));
      });
      await step('tool reports cleanup', async () => ok('tool reports cleanup', await svc.from('crew_tool_reports').delete().eq('line_id', lineId)));
      await step('tool line cleanup', async () => ok('tool line cleanup', await svc.from('crew_tool_lines').delete().eq('id', lineId)));
    }
    if (crewId) await step('crew cleanup', async () => ok('crew cleanup', await svc.from('crews').delete().eq('id', crewId)));
    await step('supervisor cleanup', () => supervisor.cleanup());
  }
});
