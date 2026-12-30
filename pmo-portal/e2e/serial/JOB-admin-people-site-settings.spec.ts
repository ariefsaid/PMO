// @e2e-isolation: serial - changes an organisation-wide limit and clearance checklist, then restores both.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';
import { need, ORG_ID, serviceClient } from '../support/jobJourney';

const must = need('admin people and site settings');
test('an Admin saves and reads back a checklist item and quantity limit', async ({ page }) => {
  const db = serviceClient('admin people and site settings cleanup');
  const org = must('read settings', await db.from('organizations').select('clearance_checklist_enabled').eq('id', ORG_ID).single()) as { clearance_checklist_enabled: boolean };
  const item = `E2E clearance ${Date.now()}`;
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/quantity-limit' });
  const limit = page.getByLabel('Limit per work order');
  await expect(limit).toBeVisible();
  const original = await limit.inputValue();
  const next = original === '7' ? '8' : '7';
  try {
    await limit.fill(next);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await page.reload();
    await expect(limit).toHaveValue(next);
    must('enable clearance', await db.from('organizations').update({ clearance_checklist_enabled: true }).eq('id', ORG_ID).select('id').single());
    await page.goto('/administration/site-clearance');
    await page.reload();
    await page.getByLabel('Item name').last().fill(item);
    await page.getByRole('button', { name: 'Add item' }).click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await page.reload();
    await expect.poll(async () => page.getByRole('textbox', { name: 'Item name' }).evaluateAll((nodes) => nodes.map((node) => (node as HTMLInputElement).value))).toContain(item);
  } finally {
    const { error: itemError } = await db.from('clearance_items').delete().eq('org_id', ORG_ID).eq('name', item);
    const { error: switchError } = await db.from('organizations').update({ clearance_checklist_enabled: org.clearance_checklist_enabled }).eq('id', ORG_ID);
    await page.goto('/administration/quantity-limit');
    const changed = await limit.inputValue() !== original;
    await limit.fill(original);
    const save = page.getByRole('button', { name: 'Save changes' });
    if (changed) await save.click();
    await expect(save).toHaveCount(0);
    expect.soft(itemError, 'Remove the temporary clearance item').toBeNull();
    expect.soft(switchError, 'Restore the clearance setting').toBeNull();
  }
});
