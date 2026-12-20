// @e2e-isolation: read-only — the seeded project manager reads the dashboard and follows an existing link.
import { test, expect } from '@playwright/test';
import { openAppPath, signIn, waitForFonts } from './helpers';
import { overrideProfile } from './support/profile-override';

// The captured seed account has the Project Manager role (supabase/seed.sql), matching the PM persona.
for (const width of [1440, 390]) {
  test(`PM reads waiting before project figures at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await overrideProfile(page, { locale: 'en' });
    await signIn(page, 'pm@acme.test');
    await openAppPath(page, '/');
    await waitForFonts(page);
    const waits = page.getByTestId('waits-on-you');
    const projects = page.getByTestId('pm-projects');
    const contract = page.getByTestId('kpi-my-contract-value');
    await expect(waits).toBeVisible();
    await expect(projects).toBeVisible();
    await expect(contract).toBeVisible();
    await expect(waits.getByRole('listitem').first()).toBeVisible();
    const order = await waits.evaluate((element) => {
      const project = document.querySelector('[data-testid="pm-projects"]');
      const figure = document.querySelector('[data-testid="kpi-my-contract-value"]');
      return !!project && !!figure &&
        !!(element.compareDocumentPosition(project) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        !!(project.compareDocumentPosition(figure) & Node.DOCUMENT_POSITION_FOLLOWING) &&
        element.getBoundingClientRect().top < project.getBoundingClientRect().top &&
        project.getBoundingClientRect().top < figure.getBoundingClientRect().top;
    });
    expect(order).toBe(true);
    const pair = page.getByTestId('pm-position-pair');
    await pair.scrollIntoViewIfNeeded();
    const workInHand = page.getByTestId('dashboard-work-in-hand');
    const plan = page.getByRole('heading', { name: 'Plan vs actual' });
    await expect(workInHand).toBeVisible();
    await expect(plan).toBeVisible();
    await expect(page.getByText('Position', { exact: true })).toBeVisible();
    await expect(page.getByText('Lists', { exact: true })).toBeVisible();
    const handBox = await workInHand.boundingBox();
    const planBox = await plan.boundingBox();
    if (!handBox || !planBox) throw new Error('Position cards need visible bounds');
    if (width >= 900) {
      expect(planBox.x).toBeGreaterThan(handBox.x + handBox.width);
      expect(Math.abs(planBox.y - handBox.y)).toBeLessThan(60);
    } else {
      expect(planBox.y).toBeGreaterThan(handBox.y + handBox.height);
    }
    const row = waits.getByRole('link').first();
    await expect(row).toBeVisible();
    const href = await row.getAttribute('href');
    expect(href).toBeTruthy();
    const destination = new URL(href!, page.url()).href;
    await row.click();
    await expect(page).toHaveURL(destination);
  });
}
