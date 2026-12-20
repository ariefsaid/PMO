import { installJobTap, expectJobEvents } from '../support/jobAnalytics';
// @e2e-isolation: serial — this journey changes the organisation-wide project-number pattern and restores it in finally.
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { login, pickComboboxOption, requireServiceRoleKey, visibleToast } from '../helpers';

test.setTimeout(120_000);

test('AC-CODE-001 + AC-CODE-002: Admin saves a client-segment pattern and a PM creates a project with an editable unique number', async ({ page }) => {
  const runId = Date.now();
  const companyName = `E2E-Number-Client-${runId}`;
  const projectName = `E2E-Number-Project-${runId}`;
  const clientSegment = `SEG${runId}`;
  const chosenNumber = `MANUAL-${runId}`;
  const clientCode = `CLIENT-${runId}`;
  const customPattern = `E2E-{CLIENT}-{YY}-{SEQ4}`;

  await login(page, 'admin@acme.test');
  await installJobTap(page);
  await page.goto('/administration/projects#org-project-number-pattern');
  await expect(page.getByTestId('administration-panel-projects')).toBeVisible();
  const patternInput = page.getByRole('textbox', { name: 'Project number pattern' });
  await expect(patternInput).toBeVisible({ timeout: 15_000 });
  const originalPattern = await patternInput.inputValue();

  try {
    await patternInput.fill(customPattern);
    await expectJobEvents(page, 'ADM-5', ['user_job_started']);
    const savePattern = page.getByRole('button', { name: 'Save changes' });
    await expect(savePattern).toBeEnabled();
    await savePattern.click();
    await expect(visibleToast(page, 'Changes saved')).toBeVisible({ timeout: 15_000 });
    await expectJobEvents(page, 'ADM-5', ['user_job_started', 'user_job_done']);
    await page.reload();
    await expect(page.getByRole('textbox', { name: 'Project number pattern' })).toHaveValue(customPattern, { timeout: 15_000 });

    // Create an expendable Client row; no seeded company or project is changed.
    await page.goto('/companies');
    await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });
    await page.getByRole('button', { name: /new company/i }).click();
    const companyDialog = page.getByRole('dialog');
    await companyDialog.getByLabel(/company name/i).fill(companyName);
    await companyDialog.locator('select').first().selectOption('Client');
    await companyDialog.getByRole('button', { name: /create company/i }).click();
    await expect(companyDialog).not.toBeVisible({ timeout: 15_000 });

    const companyRow = page.locator('table tbody tr').filter({
      has: page.getByRole('link', { name: `Open ${companyName}`, exact: true }),
    });
    await expect(companyRow).toBeVisible({ timeout: 15_000 });
    await companyRow.getByRole('link', { name: `Open ${companyName}`, exact: true }).click();
    await expect(page).toHaveURL(/\/companies\/[0-9a-f-]+$/i, { timeout: 15_000 });
    await page.getByTestId('company-edit').click();
    const editCompanyDialog = page.getByRole('dialog');
    await editCompanyDialog.getByLabel(/client number segment/i).fill(clientSegment);
    await editCompanyDialog.getByRole('button', { name: /save company/i }).click();
    await expect(editCompanyDialog).not.toBeVisible({ timeout: 15_000 });

    await login(page, 'pm@acme.test');
    await page.goto('/projects');
    await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /new project/i }).click();
    await page.getByLabel(/project name/i).fill(projectName);
    await page.getByLabel(/origination stage/i).selectOption('Internal Project');
    await pickComboboxOption(page, page, /client company/i, new RegExp(companyName));

    const pmoNumber = page.getByLabel('PMO Project Number');
    await expect(pmoNumber).toHaveValue(new RegExp(`^E2E-${clientSegment}-\\d{2}-\\d{4,}$`), { timeout: 15_000 });
    // The Admin-defined token pattern is expanded, while the proposed value remains editable.
    await pmoNumber.fill(chosenNumber);
    await page.getByLabel('Client Project Code').fill(clientCode);
    await page.getByRole('button', { name: /^Create project$/i }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u, { timeout: 15_000 });

    await expect(page.getByRole('heading', { name: projectName })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Project details', exact: true }).click();
    await expect(page.getByText('PMO Project Number', { exact: true }).locator('..')).toContainText(chosenNumber);
    await expect(page.getByText('Client Project Code', { exact: true }).locator('..')).toContainText(clientCode);
  } finally {
    // The project (an Internal Project) and its client company outlive the run; archive both so they drop out of
    // company-wide project and company lists on a later run in the same database. Matched by this run's own names.
    const key = requireServiceRoleKey();
    if (key) {
      const admin = createClient(process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? '', key, { auth: { persistSession: false } });
      const archivedAt = new Date().toISOString();
      await admin.from('projects').update({ archived_at: archivedAt }).eq('name', projectName).is('archived_at', null);
      await admin.from('companies').update({ archived_at: archivedAt }).eq('name', companyName).is('archived_at', null);
    }
    // The org-wide setting is shared by every test; always restore its original effective value.
    await login(page, 'admin@acme.test');
    await page.goto('/administration/projects#org-project-number-pattern');
    await expect(page.getByTestId('administration-panel-projects')).toBeVisible();
    const restoreInput = page.getByRole('textbox', { name: 'Project number pattern' });
    await expect(restoreInput).toBeVisible({ timeout: 15_000 });
    const currentPattern = await restoreInput.inputValue();
    if (currentPattern !== originalPattern) {
      await restoreInput.fill(originalPattern);
      const restoreButton = page.getByRole('button', { name: 'Save changes' });
      await expect(restoreButton).toBeEnabled();
      await restoreButton.click();
      await expect(visibleToast(page, 'Changes saved')).toBeVisible({ timeout: 15_000 });
      await page.reload();
    }
    await expect(page.getByRole('textbox', { name: 'Project number pattern' })).toHaveValue(originalPattern, { timeout: 15_000 });
  }
});
