// @e2e-isolation: read-only — filters and opens seeded records without changing data.
import { expect, test } from '@playwright/test';
import { login } from './helpers';
import { addBuilderFilter } from './support/filter-builder';
import { chooseStatus } from './support/statusFilter';

test('a project manager filters and opens a project and a purchase', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, 'pm@acme.test');
  await page.goto('/projects?view=table');
  await chooseStatus(page, /^Ongoing$/i);
  await page.getByRole('searchbox', { name: /search projects/i }).fill('Innovate');
  const project = page.getByRole('link', { name: 'Innovate Corp HQ Fit-Out', exact: true });
  await expect(project).toBeVisible();
  await project.click();
  await expect(page.getByTestId('record-header')).toContainText('Innovate Corp HQ Fit-Out');

  await page.goto('/procurement?tab=all&view=grouped');
  await addBuilderFilter(page, 'Status', { option: 'Paid' });
  await page.getByRole('searchbox', { name: 'Search procurements' }).fill('Meridian');
  const purchase = page.getByRole('link', { name: 'PV Modules — Meridian 4.2 MW' });
  await expect(purchase).toBeVisible();
  await purchase.click();
  await expect(page.getByTestId('record-header')).toContainText('PV Modules — Meridian 4.2 MW');
});
