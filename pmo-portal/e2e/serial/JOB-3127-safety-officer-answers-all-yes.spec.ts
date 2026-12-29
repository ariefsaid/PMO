// @e2e-isolation: serial — the work-order safety section only renders while the organisation-wide safety-records switch is on; the spec sets it for the run and restores the prior value. It owns its project, work order, safety day and checklist items (all deleted in finally).
/**
 * JOB-3127 — the safety officer answers the rest of the pre-work checklist with the one action (#3127, #3858).
 * Goal oracle: a No keeps its answer and note, every open question reads yes after the one click, and the day can proceed — the officer
 * submits and locks it without a refusal. The checklist items the job needs are created the way an
 * Admin creates them (the organisation's active safety list), and removed again after the run.
 */
import { test, expect } from '@playwright/test';
import { ORG_ID, need, ok, runId, serviceClient } from '../support/jobFixtures';
import { orgToday } from '../support/jobJourney';
import { roleJobUser } from '../support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3127 the safety officer answers every pre-work question with one action', async ({ page }) => {
  const svc = serviceClient('JOB-3127');
  const run = runId('s3127');
  const starter = await roleJobUser(svc, 'site_supervisor', runId('s3127-sup'), 'Engineer');
  const officer = await roleJobUser(svc, 'safety_officer', runId('s3127-off'), 'Engineer');
  let switchBefore = false;
  let switchTouched = false;
  let projectId = '';
  let workOrderId = '';
  const itemIds: string[] = [];
  try {
    switchBefore = Boolean(need('org switch read', await svc.from('organizations').select('safety_records_enabled').eq('id', ORG_ID).single()).safety_records_enabled);
    ok('org switch on', await svc.from('organizations').update({ safety_records_enabled: true }).eq('id', ORG_ID));
    switchTouched = true;
    // The organisation's checklist (the Admin adds these items under Safety records in Project setup).
    const items = await svc.from('safety_list_items').insert([
      { org_id: ORG_ID, kind: 'checklist_item', label: `${run} access route walked`, position: 1 },
      { org_id: ORG_ID, kind: 'checklist_item', label: `${run} permits checked`, position: 2 },
      { org_id: ORG_ID, kind: 'checklist_item', label: `${run} weather looked at`, position: 3 },
    ]).select('id');
    ok('checklist items', items);
    itemIds.push(...(items.data ?? []).map((i) => i.id));
    projectId = need('project', await svc.from('projects').insert({ org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD' }).select('id').single()).id;
    workOrderId = need('work order', await svc.from('work_orders').insert({
      org_id: ORG_ID, project_id: projectId, title: `${run} pipe run`, status: 'Issued',
      issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD',
    }).select('id').single()).id;
    // Created after the items, so the day carries the checklist (the org's active list is copied onto every new day).
    const dayId = need('day', await svc.from('safety_days').insert({ org_id: ORG_ID, project_id: projectId, work_order_id: workOrderId, work_date: orgToday(), author_id: starter.id }).select('id').single()).id;
    const copied = await svc.from('safety_checklist_answers').select('id').eq('day_id', dayId);
    ok('checklist copied onto the day', copied);
    if ((copied.data ?? []).length !== 3) throw new Error(`checklist setup: expected 3 copied items, got ${(copied.data ?? []).length}`);

    await officer.signIn(page);
    await page.goto(`/safety-days/${dayId}`);
    const rows = page.getByTestId('safety-checklist-row');
    await expect(rows).toHaveCount(3);
    await expect(page.locator('[data-testid="safety-checklist-row"][data-answer=""]')).toHaveCount(3);
    const weather = rows.filter({ hasText: `${run} weather looked at` });
    await weather.getByRole('combobox').selectOption({ label: 'No' });
    await expect(weather).toHaveAttribute('data-answer', 'no', { timeout: 15_000 });
    const note = weather.getByRole('textbox');
    await note.fill('Strong wind');
    await note.blur();
    await expect.poll(async () => need('note', await svc.from('safety_checklist_answers').select('note').eq('day_id', dayId).eq('label', `${run} weather looked at`).single()).note).toBe('Strong wind');
    await page.getByTestId('safety-checklist-all-yes').click();
    // Goal oracle: the open questions read yes, and the No keeps its answer and note.
    await expect(page.locator('[data-testid="safety-checklist-row"][data-answer="yes"]')).toHaveCount(2);
    await expect(weather).toHaveAttribute('data-answer', 'no');
    await expect(note).toHaveValue('Strong wind');
    // And the day can proceed: the officer submits and locks it without a refusal.
    await page.getByTestId('safety-submit').click();
    await page.getByRole('button', { name: 'Submit and lock' }).last().click();
    await expect(page.getByText('Locked').first()).toBeVisible({ timeout: 15_000 });
  } finally {
    if (workOrderId) ok('safety days cleanup', await svc.from('safety_days').delete().eq('work_order_id', workOrderId));
    if (workOrderId) ok('work order cleanup', await svc.from('work_orders').delete().eq('id', workOrderId));
    if (projectId) ok('project cleanup', await svc.from('projects').delete().eq('id', projectId));
    for (const id of itemIds) ok('checklist item cleanup', await svc.from('safety_list_items').delete().eq('id', id));
    if (switchTouched) ok('org switch restore', await svc.from('organizations').update({ safety_records_enabled: switchBefore }).eq('id', ORG_ID));
    await officer.cleanup();
    await starter.cleanup();
  }
});
