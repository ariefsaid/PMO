// @e2e-isolation: read-only — each role finds its existing settings destinations without making changes.
import { test, expect } from '@playwright/test';
import { signIn } from './helpers';

test('admin finds the nine Administration groups and their destinations', async ({ page }) => {
  await signIn(page, 'admin@mp-pmo.test', { goto: '/administration/users' });
  const nav = page.getByRole('navigation', { name: 'Administration sections' });
  for (const group of ['People and access', 'Finance', 'Purchasing', 'Stock', 'Projects and sites', 'Equipment', 'General', 'Connections', 'Plan']) {
    await expect(nav.getByText(group, { exact: true })).toBeVisible();
  }
  for (const [name, path] of [['Purchase types', '/purchase-types/settings'], ['Stock transfers and reservations', '/stock/setup'], ['Monthly equipment plan', '/equipment-plans/settings'], ['Equipment targets', '/equipment/availability']]) {
    await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('href', path);
  }
  await nav.getByRole('link', { name: 'People', exact: true }).click();
  await expect(page).toHaveURL(/\/administration\/people$/);
  await expect(nav.getByRole('link', { name: 'People', exact: true })).toHaveAttribute('aria-current', 'page');
});

test('finance sees only its current Administration sections', async ({ page }) => {
  await signIn(page, 'finance@mp-pmo.test', { goto: '/administration/exchange-rates' });
  const nav = page.getByRole('navigation', { name: 'Administration sections' });
  for (const name of ['People', 'Document types', 'Exchange rates', 'Cost attribution']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  for (const name of ['Users', 'Accounting setup', 'Stock transfers and reservations', 'Equipment targets']) await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'People', exact: true }).click();
  await expect(page).toHaveURL(/\/administration\/people$/);
});
