// @e2e-isolation: serial - changes organisation-wide equipment settings and restores them in the same journey.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';

test('an admin saves and reads back equipment targets and the plan approval step', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/equipment-targets' });
  const target = page.getByLabel('Availability target (%)');
  await expect(target).toBeVisible();
  const originalTarget = await target.inputValue();
  const nextTarget = originalTarget === '91' ? '92' : '91';
  try {
    await target.fill(nextTarget);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await page.reload();
    await expect(target).toHaveValue(nextTarget);
  } finally {
    const changed = await target.inputValue() !== originalTarget;
    await target.fill(originalTarget);
    const save = page.getByRole('button', { name: 'Save changes' });
    if (changed) await save.click();
    await expect(save).toHaveCount(0);
  }
  await page.goto('/administration/equipment-plan');
  const step = page.getByLabel('Approval step');
  await expect(step).toBeVisible();
  const originalStep = await step.inputValue();
  const nextStep = originalStep === 'senior_role' ? 'spend_approvers' : 'senior_role';
  try {
    await step.selectOption(nextStep);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await page.reload();
    await expect(step).toHaveValue(nextStep);
  } finally {
    const changed = await step.inputValue() !== originalStep;
    await step.selectOption(originalStep);
    const save = page.getByRole('button', { name: 'Save changes' });
    if (changed) await save.click();
    await expect(save).toHaveCount(0);
  }
});
