// @e2e-isolation: read-only — signs in as the seeded Project Manager and opens a seeded project; no DB writes.
import { test, expect, type Page } from '@playwright/test';
import { signIn } from './helpers';

/**
 * #2972 — a Project Manager opens a project and gets the Overview without the code of the other sections. A section
 * downloads when the pointer reaches its tab, and it opens on the click. On a phone the section list does the same.
 */
test.use({ serviceWorkers: 'block' });

const PROJECT = '/projects/41000000-0000-0000-0000-000000000001';
const SECTION_CODE = /\/(BudgetTab|ProcurementTab|MaterialsTab|TasksTab|IssuesTab|DocumentsTab|WorkOrdersTab|BillingTab|ContractCascade|WorkOrdersBoard)\b/;

function sectionDownloads(page: Page): string[] {
  const names: string[] = [];
  page.on('request', (request) => {
    const name = SECTION_CODE.exec(new URL(request.url()).pathname)?.[1];
    if (name) names.push(name);
  });
  return names;
}

test('#2972 a Project Manager opens a project without the code of the other sections, then opens Budget', async ({ page }) => {
  await signIn(page, 'pm@acme.test');
  const downloads = sectionDownloads(page);
  await page.goto(PROJECT);
  await expect(page.getByRole('heading', { level: 1, name: /Meridian Steelworks/ })).toBeVisible();
  // The curve is on the first screen and is the last part of the Overview to load.
  await expect(page.getByRole('img', { name: /Project S-curve/ })).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(downloads).toEqual([]);

  const budget = page.getByRole('tab', { name: 'Budget' });
  await budget.hover();
  await expect.poll(() => downloads).toContain('BudgetTab');
  expect(downloads.filter((name) => name !== 'BudgetTab')).toEqual([]);
  await budget.click();
  await expect(page).toHaveURL(new RegExp(`${PROJECT}/budget$`));
  await expect(page.getByRole('tabpanel', { name: 'Budget' }).locator('[data-first-content="ready"]').first()).toBeVisible();
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('#2972 on a phone the curve shows when the reader scrolls to it, and the section list opens Tasks', async ({ page }) => {
    await signIn(page, 'pm@acme.test');
    const downloads = sectionDownloads(page);
    await page.goto(PROJECT);
    await expect(page.getByRole('heading', { level: 1, name: /Meridian Steelworks/ })).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(downloads).toEqual([]);

    await page.getByRole('heading', { name: 'Phase timeline' }).scrollIntoViewIfNeeded();
    const curve = page.getByRole('img', { name: /Project S-curve/ });
    await page.locator('main').hover();
    await expect(async () => {
      await page.mouse.wheel(0, 400);
      await expect(curve).toBeInViewport({ timeout: 500 });
    }).toPass();

    const sections = page.getByRole('button', { name: /Overview.*1 of/ });
    await sections.click();
    await page.getByRole('dialog', { name: 'Project sections' }).getByRole('button', { name: /^Tasks/ }).click();
    await expect(page).toHaveURL(new RegExp(`${PROJECT}/tasks$`));
    await expect(page.locator('#project-detail-tabpanel-tasks [data-first-content="ready"]').first()).toBeVisible();
    expect(downloads).toContain('TasksTab');
  });
});
