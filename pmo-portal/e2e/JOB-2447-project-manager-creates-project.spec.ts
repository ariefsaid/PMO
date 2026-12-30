// @e2e-isolation: self-isolated — creates uniquely named projects and deletes them in afterEach; no seed row is changed.
/** #2447 — goal: a Project Manager creates a project and lands on it, on a desktop and on a phone. Leaving first is the
 *  breadcrumb on a desktop and the one back link on a phone, and both ask before typed input is lost. */
import { test, expect } from '@playwright/test';
import { signIn, stubErpProjectSync } from './helpers';
import { need, ok, serviceClient, uniq } from './support/jobFixtures';

const admin = serviceClient('JOB-2447-PM');
let project = '';

test.afterEach(async () => {
  if (project) ok('project cleanup', await admin.from('projects').delete().eq('name', project));
  project = '';
});

for (const { name, width, height, phone } of [
  { name: 'desktop', width: 1440, height: 900, phone: false },
  { name: 'phone', width: 390, height: 844, phone: true },
]) {
  test(`JOB-2447-PM a project manager leaves and then creates a project on a ${name}`, async ({ page }) => {
    test.setTimeout(90_000);
    const run = uniq();
    project = `Create shell ${run}`;
    await page.setViewportSize({ width, height });
    await signIn(page, 'pm@acme.test');
    await stubErpProjectSync(page);

    // Leave with typed input: one way back at this width, and it asks first.
    await page.goto('/projects/new');
    await page.getByLabel(/project name/i).fill('Half typed');
    const back = page.getByRole('button', { name: 'Back to Projects' });
    const parentLink = page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Projects' });
    if (phone) {
      await expect(parentLink).toHaveCount(0);
      await back.click();
    } else {
      await expect(back).toHaveCount(0);
      await parentLink.click();
    }
    await page.getByRole('alertdialog', { name: 'Discard your changes?' }).getByRole('button', { name: 'Discard' }).click();
    await expect(page).toHaveURL(/\/projects(\?.*)?$/);

    // Create it.
    await page.goto('/projects/new');
    await page.getByLabel(/project name/i).fill(project);
    await page.getByRole('combobox', { name: /client company/i }).click();
    await page.getByRole('listbox').getByRole('option').first().click();
    const number = page.getByLabel(/PMO Project Number/i);
    const create = page.getByTestId('form-bar').getByRole('button', { name: 'Create project' });
    await expect(async () => {
      if (!(await number.inputValue())) await number.fill(`J2447-${run}`);
      await expect(create).toBeEnabled({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await create.click();

    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}/u, { timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1, name: project })).toBeVisible({ timeout: 20_000 });
    const saved = need('project', await admin.from('projects').select('id').eq('name', project).single());
    expect(page.url()).toContain(saved.id);
  });
}
