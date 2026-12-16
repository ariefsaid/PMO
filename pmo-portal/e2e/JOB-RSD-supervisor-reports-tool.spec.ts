// @e2e-isolation: self-isolated — creates its own disposable site supervisor login, a controllerless crew and a tool line per run, and deletes all owned rows in finally.
/**
 * JOB-RSD — the crew field-controller default (RR-3, FR-RSD-007).
 * The crew names no field controller and no Admin sets one. The organisation's site supervisor opens the crew's
 * tools sheet, reports a lost tool for it, and the open report reads back with the supervisor as its reporter.
 */
import { test, expect, type Page } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { visibleToast, pickComboboxOption, exactly } from './helpers';

test.setTimeout(180_000);

/** The Crew picker lands on a crew by itself (the person's own, else the first); pick the wanted one only when another is showing. */
async function chooseCrew(page: Page, name: string) {
  const picker = page.getByRole('combobox', { name: /^Crew/ });
  await expect(picker).toHaveAttribute('title', /.+/, { timeout: 20_000 });
  if (((await picker.getAttribute('title')) ?? '').includes(name)) return;
  await pickComboboxOption(page, page, /^Crew/, exactly(name), name);
}

test('JOB-RSD the site supervisor reports a tool for a crew that names no field controller', async ({ page }) => {
  const svc = serviceClient('JOB-RSD');
  const run = runId('rsd');
  const supervisor = await roleJobUser(svc, 'site_supervisor', runId('rsd-ss'));
  let crewId = '';
  let lineId = '';
  try {
    const crew = need('crew', await svc.from('crews').insert({
      org_id: ORG_ID, code: `RD${run.slice(0, 6)}`, name: `${run} ground crew`, field_controller_id: null,
    }).select('id').single());
    crewId = crew.id;
    const line = need('tool line', await svc.from('crew_tool_lines').insert({
      org_id: ORG_ID, crew_id: crewId, name: `${run} hammer`, held_qty: 3,
    }).select('id').single());
    lineId = line.id;

    // 1. Goal: the site supervisor — no named controller, no Admin setup — reports the tool.
    await supervisor.signIn(page);
    await page.goto('/crews?view=tools');
    // The shared Crew control is a combobox driven by value (as JOB-F22 drives it).
    await chooseCrew(page, `${run} ground crew`);
    const toolRow = page.getByRole('row', { name: new RegExp(`${run} hammer`) });
    await expect(toolRow).toBeVisible({ timeout: 20_000 });
    await toolRow.getByRole('button', { name: 'Report a problem' }).click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('What happened').selectOption({ label: 'Lost' });
    await sheet.getByLabel(/^Quantity/).fill('1');
    await sheet.getByLabel(/^Note/).fill('Not returned from the site store');
    await sheet.getByRole('button', { name: 'Send report' }).click();
    await expect(visibleToast(page, 'Reported. The equipment coordinator has a task.')).toBeVisible({ timeout: 15_000 });

    // 2. The open report reads back with the supervisor as its reporter.
    const reportRow = page.getByRole('row', { name: new RegExp(`${run} hammer x1`) });
    await expect(reportRow).toBeVisible({ timeout: 15_000 });
    const row = await svc.from('crew_tool_reports').select('reported_by, qty, status').eq('line_id', lineId).single();
    if (row.error) throw new Error('report read: ' + row.error.message);
    expect(row.data.reported_by).toBe(supervisor.id);
    expect(row.data.status).toBe('open');
  } finally {
    // Reporting a tool opens a task for the equipment coordinator (it references the report): the tasks go first.
    // Each step is contained, so nothing throws past the finally.
    const step = async (name: string, fn: () => Promise<void>) => {
      try { await fn(); } catch (err) { console.error(`JOB-RSD ${name} failed:`, err); }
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
