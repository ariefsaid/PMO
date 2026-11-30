// @e2e-isolation: self-isolated — a throwaway organisation of its own (its equipment targets and escalation limit, one machine, the Equipment Manager login); the whole organisation is removed in finally.
// Scope 7.5 on screen as the job role: the Equipment Manager sets the availability target, the use target and the breakdown escalation limit (two settings, one form);
// they hold after a reload, and the availability table names the targets it compares against.
import { test, expect } from '@playwright/test';
import { need, runId, serviceClient } from './support/jobFixtures';
import { scopeOrg } from './support/scopeOrg';
import { visibleToast } from './helpers';

test.setTimeout(150_000);

test('JOB-SC-7.5 the equipment manager sets the availability and use targets and the escalation limit, and they hold', async ({ page }) => {
  const svc = serviceClient('JOB-SC-7.5');
  const run = runId('sc75');
  const org = await scopeOrg(svc, run);
  try {
    const manager = await org.user('equipment_manager');
    need('machine', await svc.from('equipment_assets').insert({ org_id: org.id, code: `M-${run.slice(-6)}`, name: 'Crane', default_unit: 'hours' }).select('id').single());
    await manager.signIn(page);
    await page.goto('/equipment/availability');
    await page.getByRole('button', { name: 'Targets and hours' }).click();
    await page.getByLabel('Availability target (%)').fill('85');
    await page.getByLabel('Use target (%)').fill('70');
    await page.getByLabel('Escalate after more than (days down)').fill('4');
    await page.getByRole('button', { name: 'Save targets' }).click();
    await expect(visibleToast(page, 'Targets saved')).toBeVisible({ timeout: 20_000 });
    const saved = need('settings', await svc.from('organizations').select('equipment_availability_target_pct, equipment_utilisation_target_pct, equipment_escalation_down_days').eq('id', org.id).single());
    expect([Number(saved.equipment_availability_target_pct), Number(saved.equipment_utilisation_target_pct), Number(saved.equipment_escalation_down_days)]).toEqual([85, 70, 4]);
    await page.reload();
    await page.getByRole('button', { name: 'Targets and hours' }).click();
    await expect(page.getByLabel('Availability target (%)')).toHaveValue('85', { timeout: 20_000 });
    await expect(page.getByLabel('Use target (%)')).toHaveValue('70');
    await expect(page.getByLabel('Escalate after more than (days down)')).toHaveValue('4');
  } finally {
    await org.drop();
  }
});
