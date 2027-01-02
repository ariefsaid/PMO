// @e2e-isolation: self-isolated — owns its Engineer login, 27 look-alike projects and 27 look-alike machines (plus one archived machine and one Declined project as eligibility decoys); removes them in finally.
// JOB-3551-EQH An Engineer logs equipment hours from the normal entry (sign in, Equipment in the side navigation, Hours log), with no direct route.
// The familiar name matches 27 projects and 27 machines, so the wanted one sits past the first server page of 25 in each picker (name/code order).
// The Engineer first types the familiar name (page is full, wanted row absent), then the distinguishing code, and the server search reaches it.
// Decoys must never be offered: an archived machine and a Declined project share the code prefix. The machine is an hours machine, so the stored unit is hours.
// One explicit failure and correction: 25 hours is refused in words (one entry holds at most 24 hours) and stores nothing; 7.5 is then saved.
// Stored readback (service role): project id, machine id, work date (organisation day), quantity, unit, author. Then reload: the same row and value come back.
// ENG-10 events: each typed value sends one start, the refused one sends no done, and the done comes only after the held save is let go.
// Not proven here: the approval step (another job), and the 25-row page size itself (unit tests own it); this spec only needs the match count to exceed it.
// Command (native box, root supplies the frozen ref): scripts/test-box.sh <ref> e2e e2e/JOB-3551-EQH-engineer-logs-equipment-hours.spec.ts --project=chromium
import { test, expect } from '@playwright/test';
import { expectDoneOnlyAfterSave, expectJobEvents, installJobTap } from './support/jobAnalytics';
import { ORG_ID, need, ok, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { formatDay } from '../src/lib/format';

test.setTimeout(240_000);
const PM_ID = '00000000-0000-0000-0000-0000000000a2';
const COUNT = 27; // one more than the 25-row server page, so the last one is only reachable by searching
const pad = (n: number) => String(n).padStart(2, '0');
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test('JOB-3551-EQH Engineer finds the wanted project and machine past the first 25 by searching, logs hours once refused and once corrected, and the stored row is right after reload', async ({ page }) => {
  const svc = serviceClient('JOB-3551-EQH');
  const run = runId('J3551EQH').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const familiarProject = `Quarry road ${run}`;
  const familiarAsset = `Excavator ${run}`;
  const day = orgToday();
  const engineer = await roleJobUser(svc, 'engineer', `${run}-eng`);
  let projectIds: string[] = [];
  let assetIds: string[] = [];
  const extraProjects: string[] = [];
  const extraAssets: string[] = [];
  try {
    // 27 active look-alike projects. Numbers sort after the letters of the shared name, so project 27 is last in name order.
    const projects = need('projects', await svc.from('projects').insert(
      Array.from({ length: COUNT }, (_, i) => ({
        org_id: ORG_ID, name: `${familiarProject} ${pad(i + 1)}`, code: `QR${run}${pad(i + 1)}`, status: 'Ongoing Project', project_manager_id: PM_ID,
      })),
    ).select('id, name, code'));
    projectIds = projects.map((p) => p.id as string);
    const wantedProject = projects.find((p) => (p.name as string).endsWith(` ${pad(COUNT)}`))!;
    const decoyProject = need('declined project', await svc.from('projects').insert({
      org_id: ORG_ID, name: `${familiarProject} 99`, code: `QR${run}99`, status: 'Declined', project_manager_id: PM_ID,
    }).select('id').single());
    extraProjects.push(decoyProject.id as string);

    const assets = need('machines', await svc.from('equipment_assets').insert(
      Array.from({ length: COUNT }, (_, i) => ({
        org_id: ORG_ID, code: `000-${run}-${pad(i + 1)}`, name: familiarAsset, default_unit: 'hours',
      })),
    ).select('id, code'));
    assetIds = assets.map((a) => a.id as string);
    const wantedAsset = assets.find((a) => (a.code as string).endsWith(`-${pad(COUNT)}`))!;
    const decoyAsset = need('archived machine', await svc.from('equipment_assets').insert({
      org_id: ORG_ID, code: `000-${run}-99`, name: familiarAsset, default_unit: 'hours', archived_at: new Date().toISOString(),
    }).select('id').single());
    extraAssets.push(decoyAsset.id as string);

    // Normal entry: sign in, Equipment in the navigation, then the Hours log.
    await installJobTap(page);
    await engineer.signIn(page);
    await page.getByRole('navigation').getByRole('link', { name: 'Equipment', exact: true }).first().click();
    await page.getByRole('link', { name: 'Hours log' }).click();
    await expect(page).toHaveURL(/\/equipment\?view=hours/);
    await page.getByRole('button', { name: 'Add row' }).click();

    // Machine picker. Scoped to its own dialog and listbox: the row form also holds a native Kind select whose Work and Standby
    // options a page-wide option count would include (first native run, R14). Names are the captured ones: dialog "Equipment",
    // search "Search machines", list "machines".
    await page.getByRole('combobox', { name: 'Equipment', exact: true }).click();
    const machineDialog = page.getByRole('dialog', { name: 'Equipment', exact: true });
    const machineSearch = machineDialog.getByRole('combobox', { name: 'Search machines' });
    const machines = machineDialog.getByRole('listbox', { name: 'machines' });
    await machineSearch.fill(familiarAsset);
    await expect(machines.getByRole('option', { name: new RegExp(`000-${run}-01\\b`) })).toBeVisible({ timeout: 20_000 });
    await expect(machines.getByRole('option', { name: new RegExp(`000-${run}-${pad(COUNT)}\\b`) })).toHaveCount(0);
    // The distinguishing code reaches it on the server; the archived look-alike is never offered.
    await machineSearch.fill(wantedAsset.code as string);
    await expect(machines.getByRole('option')).toHaveCount(1, { timeout: 20_000 });
    await machines.getByRole('option', { name: new RegExp(escape(wantedAsset.code as string)) }).click();

    // Project picker: same structure, dialog "Project", search "Search projects", list "projects". The Declined look-alike is never
    // offered (the picker offers on-hand and internal projects only).
    await page.getByRole('combobox', { name: 'Project', exact: true }).click();
    const projectDialog = page.getByRole('dialog', { name: 'Project', exact: true });
    const projectSearch = projectDialog.getByRole('combobox', { name: 'Search projects' });
    const projectList = projectDialog.getByRole('listbox', { name: 'projects' });
    await projectSearch.fill(familiarProject);
    await expect(projectList.getByRole('option', { name: new RegExp(`${escape(familiarProject)} 01\\b`) })).toBeVisible({ timeout: 20_000 });
    await expect(projectList.getByRole('option', { name: new RegExp(`${escape(familiarProject)} ${pad(COUNT)}\\b`) })).toHaveCount(0);
    await projectSearch.fill(wantedProject.code as string);
    await expect(projectList.getByRole('option')).toHaveCount(1, { timeout: 20_000 });
    await projectList.getByRole('option', { name: new RegExp(escape(wantedProject.name as string)) }).click();
    await page.getByRole('button', { name: 'Add', exact: true }).click();

    // Failure first: 25 hours is refused in words and nothing is stored.
    const cell = page.getByRole('textbox', { name: new RegExp(`${escape(wantedProject.name as string)} · ${escape(formatDay(day))}, hours`) });
    await expectJobEvents(page, 'ENG-10', []);
    await cell.fill('25');
    await cell.press('Tab');
    await expect(page.getByText(/One entry holds at most 24 hours/)).toBeVisible({ timeout: 15_000 });
    const none = await svc.from('equipment_usage_entries').select('id').eq('asset_id', wantedAsset.id as string);
    expect(none.data ?? []).toHaveLength(0);

    // Correction: 7.5 hours is saved.
    await cell.fill('7.5');
    await expectDoneOnlyAfterSave(page, 'ENG-10', 'rpc/save_equipment_usage', () => cell.press('Tab'), { startsBefore: 1, starts: 2 });
    await expect.poll(async () => {
      const r = await svc.from('equipment_usage_entries').select('project_id, asset_id, work_date, quantity, unit, kind, author_id').eq('asset_id', wantedAsset.id as string);
      return JSON.stringify((r.data ?? []).map((e) => [e.project_id, e.asset_id, e.work_date, Number(e.quantity), e.unit, e.kind, e.author_id]));
    }, { timeout: 30_000 }).toBe(JSON.stringify([[wantedProject.id, wantedAsset.id, day, 7.5, 'hours', 'work', engineer.id]]));

    // Reload: the row comes back from the store with the same project, machine, day and hours.
    await page.reload();
    await expect(page.getByRole('textbox', { name: new RegExp(`${escape(wantedProject.name as string)} · ${escape(formatDay(day))}, hours`) })).toHaveValue(/^7[.,]5$/, { timeout: 30_000 });
    // Nothing else was stored for the decoys or the other look-alikes.
    const all = await svc.from('equipment_usage_entries').select('id').in('asset_id', [...assetIds, ...extraAssets]);
    expect(all.data ?? []).toHaveLength(1);
  } finally {
    const allAssets = [...assetIds, ...extraAssets];
    if (allAssets.length) {
      ok('usage cleanup', await svc.from('equipment_usage_entries').delete().in('asset_id', allAssets));
      await svc.from('equipment_status_days').delete().in('asset_id', allAssets);
      await svc.from('equipment_status_history').delete().in('asset_id', allAssets);
      await svc.from('equipment_assets').delete().in('id', allAssets);
    }
    const allProjects = [...projectIds, ...extraProjects];
    if (allProjects.length) await svc.from('projects').delete().in('id', allProjects);
    await engineer.cleanup();
  }
});
