// @e2e-isolation: self-isolated — creates its own disposable HR officer login and one uniquely-named person, and deletes every row it owns in finally.
/**
 * JOB-H4 — the HR officer marks a person as left (#3291, owner ruling 1 Dec 2026).
 * Signed in as the HR officer (the job role itself, no higher access), they open the People register, mark a person as
 * left from the register's row action, and find them under Former staff. The
 * right itself is proven at the database layer
 * (supabase/tests/2958_hr_officer_marks_left.test.sql); this journey proves the job on the screen.
 * Goal oracle: after the confirm the person is out of Active and visible under Former staff, still on record.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, ok, need, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

test('JOB-H4 the HR officer marks a person as left and finds them under Former staff', async ({ page }) => {
  const svc = serviceClient('JOB-H4');
  const run = runId('h4');
  const hrOfficer = await roleJobUser(svc, 'hr_officer', runId('h4-hro'));
  const name = `${run} Rigger`;
  try {
    need('leaver', await svc.from('people').insert({
      org_id: ORG_ID, code: `${run}-LV`, name, job_title: 'Rigger',
    }).select('id').single());

    // 1. The HR officer opens the People register and finds the person on the Active register.
    await hrOfficer.signIn(page);
    await page.goto('/people');
    const row = page.getByRole('row', { name: new RegExp(name) });
    await expect(row).toBeVisible({ timeout: 15_000 });

    // 2. They mark the person as left themselves — the right the owner ruled theirs (#3291).
    await row.getByRole('button', { name: 'Row actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Mark as left', exact: true }).click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('First day off crew roster');
    await confirm.getByRole('button', { name: 'Mark as left' }).click();

    // 3. The person leaves the Active list and appears under Former staff, still on record.
    await expect(page.getByRole('link', { name })).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole('button', { name: 'Former staff' }).click();
    const former = page.getByRole('row', { name: new RegExp(name) });
    await expect(former).toBeVisible({ timeout: 15_000 });
    await expect(former.getByText('Former staff')).toBeVisible();
  } finally {
    ok('people cleanup', await svc.from('people').delete().eq('org_id', ORG_ID).like('name', `${run}%`));
    await hrOfficer.cleanup();
  }
});
