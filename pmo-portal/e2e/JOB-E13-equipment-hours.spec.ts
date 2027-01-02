// @e2e-isolation: self-isolated — each test owns its login, project, machine and usage entry, and deletes them in finally.
/** JOB-E13 field lane: a site supervisor (CF-FC-5) and an equipment officer (CF-EQ-4) each log a day's machine hours. The Engineer (ENG-10) is checked in JOB-3551. The job starts at the typed value and is done only after the save. */
import { test, expect } from '@playwright/test';
import { pickComboboxOption } from './helpers';
import { expectDoneOnlyAfterSave, installJobTap } from './support/jobAnalytics';
import { cleanupAll, need, ORG_ID, ownProject, runId, serviceClient } from './support/jobFixtures';
import { orgToday } from './support/jobJourney';
import { roleJobUser } from './support/roleJobUser';
import { formatDay } from '../src/lib/format';

test.setTimeout(120_000);

for (const { role, job } of [
  { role: 'site_supervisor', job: 'CF-FC-5' },
  { role: 'equipment_officer', job: 'CF-EQ-4' },
]) {
  test(`JOB-E13 ${job} the ${role} logs machine hours`, async ({ page }) => {
    const db = serviceClient(`JOB-E13 ${job}`);
    const run = runId('e13hours');
    const day = orgToday();
    const person = await roleJobUser(db, role, `${run}-${role}`);
    let projectId = ''; let assetId = '';
    try {
      projectId = await ownProject(db, `${run} project`);
      assetId = need('machine', await db.from('equipment_assets').insert({ org_id: ORG_ID, code: run, name: `${run} roller`, default_unit: 'hours' }).select('id').single()).id;
      await installJobTap(page);
      await person.signIn(page);
      await page.goto('/equipment?view=hours');
      await page.getByRole('button', { name: 'Add row' }).click();
      await pickComboboxOption(page, page, /^Equipment/, new RegExp(run), run);
      await pickComboboxOption(page, page, /^Project/, new RegExp(`${run} project`), run);
      await page.getByRole('button', { name: 'Add', exact: true }).click();
      const cell = page.getByRole('textbox', { name: new RegExp(`${run} roller · .* · ${formatDay(day)}, hours`) });
      await expect(cell).toBeVisible();
      await cell.fill('6');
      await expectDoneOnlyAfterSave(page, job, 'rpc/save_equipment_usage', () => cell.press('Tab'), {
        startsBefore: 0,
        whileHeld: async () => expect(need('unsaved hours', await db.from('equipment_usage_entries').select('id').eq('asset_id', assetId))).toEqual([]),
      });
      await expect(page.getByRole('listitem').getByText(new RegExp(`^Saved: .*${run} roller`))).toBeVisible({ timeout: 15_000 });
      expect(need('saved hours', await db.from('equipment_usage_entries').select('quantity, work_date, author_id').eq('asset_id', assetId)))
        .toEqual([{ quantity: 6, work_date: day, author_id: person.id }]);
    } finally {
      await cleanupAll(db, [
        ['equipment_usage_entries', 'asset_id', assetId ? [assetId] : []], ['equipment_assets', 'id', assetId ? [assetId] : []],
        ['projects', 'id', projectId ? [projectId] : []],
      ]);
      await person.cleanup();
    }
  });
}
