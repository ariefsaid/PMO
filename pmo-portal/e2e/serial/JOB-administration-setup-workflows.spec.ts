// @e2e-isolation: serial - changes an organisation-wide switch and restores its original value.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from '../helpers';

const project = '40000000-0000-0000-0000-000000000001';

test('Admin enables setup and unlocks work order import', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/setup-workflows' });
  const toggle = page.getByRole('switch', { name: 'Work order import and opening balances' });
  await expect(toggle).toBeVisible();
  const original = await toggle.getAttribute('aria-checked');
  try {
    if (original === 'true') {
      await toggle.click();
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    }
    await toggle.click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    await page.reload();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    await page.goto(`/projects/${project}/orders`);
    await page.getByRole('button', { name: 'Export & import' }).click();
    await expect(page.getByRole('button', { name: 'Import work orders' })).toBeVisible();
  } finally {
    await page.goto('/administration/setup-workflows');
    await expect(toggle).toBeVisible();
    if (await toggle.getAttribute('aria-checked') !== original) {
      await toggle.click();
      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(page.getByRole('button', { name: /^(Save changes|Saving…)$/ })).toHaveCount(0);
    }
  }
});

test('Finance sees no setup card or Administration link on the Finance hub', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'finance@acme.test', { goto: '/finance' });
  await expect(page.getByRole('heading', { name: 'Finance', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Setup workflows' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Enable setup workflows' })).toHaveCount(0);
  await expect(page.getByRole('switch', { name: 'Work order import and opening balances' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Set up in Administration' })).toHaveCount(0);
});
