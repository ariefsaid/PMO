// @e2e-isolation: self-isolated — creates one uniquely named project and searches only its own row.
import { test, expect } from '@playwright/test';
import { login, pickComboboxOption } from './helpers';

test.setTimeout(90_000);

test('AC-CODE-003: PMO Project Number and Client Project Code are separately visible and either search opens the same project', async ({ page }) => {
  const runId = Date.now();
  const projectName = `E2E-Project-Identifiers-${runId}`;
  const clientCode = `CLIENT-${runId}`;

  await login(page, 'pm@acme.test');
  await page.goto('/projects');
  await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /new project/i }).click();

  await page.getByLabel(/project name/i).fill(projectName);
  await page.getByLabel(/origination stage/i).selectOption('Internal Project');
  await pickComboboxOption(page, page, /client company/i, /^Meridian Steelworks/);

  const pmoNumberField = page.getByLabel('PMO Project Number');
  await expect(pmoNumberField).toHaveValue(/^PRJ-\d{2}-\d{4,}$/, { timeout: 15_000 });
  const pmoNumber = await pmoNumberField.inputValue();
  await page.getByLabel('Client Project Code').fill(clientCode);
  await page.getByRole('button', { name: /^Create project$/i }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u, { timeout: 15_000 });

  await expect(page.getByRole('heading', { name: projectName })).toBeVisible({ timeout: 15_000 });
  // PD-A: the codes live once, in the header's Project details popover.
  await page.getByRole('button', { name: 'Project details', exact: true }).click();
  // The popover body is a lazy chunk: on a cold dev server it shows a skeleton for longer than the 5 s default.
  await expect(page.getByText('PMO Project Number', { exact: true }).locator('..')).toContainText(pmoNumber, { timeout: 20_000 });
  await expect(page.getByText('Client Project Code', { exact: true }).locator('..')).toContainText(clientCode, { timeout: 20_000 });

  const findProjectBy = async (value: string) => {
    await page.goto('/projects');
    await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 20_000 });
    await page.getByRole('tab', { name: 'All', exact: true }).click();
    await page.getByRole('tab', { name: 'Table', exact: true }).click();
    const search = page.getByLabel('Search projects');
    await search.fill(value);
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe(value);
    // At 1280px the Table view is a real table (cards only below a 900px container), so the project is a row.
    const projectCard = page.getByTestId('projects-table-container').getByRole('row')
      .filter({ has: page.getByRole('link', { name: projectName, exact: true }) });
    await expect(projectCard).toBeVisible({ timeout: 15_000 });
    await expect(projectCard).toContainText(pmoNumber);
    await expect(projectCard).toContainText(clientCode);
    await projectCard.getByRole('link', { name: projectName, exact: true }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]+$/i, { timeout: 15_000 });
    await expect(page.getByRole('heading', { name: projectName })).toBeVisible({ timeout: 15_000 });
    return page.url();
  };

  const numberRoute = await findProjectBy(pmoNumber);
  const clientCodeRoute = await findProjectBy(clientCode);
  expect(clientCodeRoute).toBe(numberRoute);
});
