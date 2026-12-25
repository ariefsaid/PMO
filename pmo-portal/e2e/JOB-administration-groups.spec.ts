// @e2e-isolation: read-only — each role finds its existing settings destinations without making changes.
import { test, expect } from '@playwright/test';
import { pinEnglishLocale, signIn } from './helpers';

test('admin finds the nine Administration groups and their destinations', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/users' });
  const nav = page.getByRole('navigation', { name: 'Administration sections' });
  for (const group of ['People and access', 'Finance', 'Purchasing', 'Stock', 'Projects and sites', 'Equipment', 'General', 'Connections', 'Plan']) {
    await expect(nav.getByText(group, { exact: true })).toBeVisible();
  }
  for (const [name, path] of [['Leave and phone check-in', '/administration/leave-phone'], ['Site clearance', '/administration/site-clearance'], ['Quantity change limit', '/administration/quantity-limit'], ['Work order import and opening balances', '/administration/setup-workflows'], ['Purchase types', '/administration/purchase-types'], ['Material requests', '/administration/material-requests'], ['Stock transfers and reservations', '/administration/stock-transfers'], ['Monthly equipment plan', '/administration/equipment-plan'], ['Equipment targets', '/administration/equipment-targets']]) {
    await expect(nav.getByRole('link', { name, exact: true })).toHaveAttribute('href', path);
  }
});

test('admin opens each accounting and project settings group from the navigation', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'admin@acme.test', { goto: '/administration/users' });
  const nav = page.getByRole('navigation', { name: 'Administration sections' });
  for (const [name, id] of [['Tax and fiscal year', 'accounting-tax'], ['Spend approvals', 'accounting-approvals'], ['Purchasing rules', 'accounting-orders'], ['Costs and account mapping', 'accounting-posting'], ['Numbering and project lists', 'projects-numbering'], ['Daily site reports', 'projects-site'], ['Work orders', 'projects-work-orders'], ['Issues', 'projects-issues']]) {
    await nav.getByRole('link', { name, exact: true }).click();
    // The first accounting group is the page itself; every other group has its own anchor.
    await expect(page).toHaveURL(id === 'accounting-tax' ? /\/administration\/accounting$/ : new RegExp(`#${id}$`));
    await expect(page.locator('[data-settings-group]:visible')).toHaveCount(1);
    await expect(page.locator(`#${id}`)).toBeVisible();
  }
  await page.goto('/administration/accounting#budget-account-map');
  await expect(page.locator('#accounting-posting')).toBeVisible();
  await expect(page.locator('#budget-account-map')).toBeVisible();
});

test('finance sees only its current Administration sections', async ({ page }) => {
  await pinEnglishLocale(page);
  await signIn(page, 'finance@acme.test', { goto: '/administration/exchange-rates' });
  const nav = page.getByRole('navigation', { name: 'Administration sections' });
  for (const name of ['People', 'Document types', 'Exchange rates', 'Cost attribution']) await expect(nav.getByRole('link', { name, exact: true })).toBeVisible();
  for (const name of ['Users', 'Leave and phone check-in', 'Site clearance', 'Quantity change limit', 'Work order import and opening balances', 'Accounting setup', 'Purchase types', 'Material requests', 'Stock transfers and reservations', 'Equipment targets']) await expect(nav.getByRole('link', { name, exact: true })).toHaveCount(0);
  await nav.getByRole('link', { name: 'People', exact: true }).click();
  await expect(page).toHaveURL(/\/administration\/people$/);
});
