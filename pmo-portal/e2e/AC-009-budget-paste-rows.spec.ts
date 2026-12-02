// @e2e-isolation: self-isolated — each test creates its own project with an Active and a Draft budget, never touches a shared seed row, and archives the project afterwards.
/** AC-009 — goal: rows pasted from a spreadsheet land in the selected Draft at the reviewed amounts and leave the Active budget alone. */
import { test, expect, type Page } from '@playwright/test';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { pinEnglishLocale, requireServiceRoleKey, signIn } from './helpers';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';
import type { Database } from '../src/lib/supabase/database.types';

type Fixture = { admin: SupabaseClient<Database>; projectId: string; activeId: string; draftId: string };

// Each journey seeds its own project with an Active (5,000) and a Draft (one 100 line) budget.
async function seedProject(): Promise<Fixture> {
  const serviceKey = requireServiceRoleKey();
  if (!serviceKey) throw new Error('AC-009 requires the local fixture service client');
  const url = requireMatchingLocalSupabaseUrls(undefined, undefined);
  const admin: SupabaseClient<Database> = createClient<Database>(url, serviceKey, { auth: { persistSession: false } });
  const suffix = `PASTE-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const projectId = crypto.randomUUID();
  const pm = await admin.from('profiles').select('id, org_id').eq('email', 'pm@acme.test').single().throwOnError();
  const orgId = pm.data.org_id;
  await admin.from('projects').insert({
    id: projectId, org_id: orgId, name: `Paste rows project ${suffix}`, status: 'Ongoing Project', currency: 'IDR',
    project_manager_id: pm.data.id,
  }).throwOnError();
  const active = await admin.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: `Active ${suffix}`, version: 1, status: 'Draft', currency: 'IDR' }).select('id').single().throwOnError();
  await admin.from('budget_line_items').insert({ org_id: orgId, budget_version_id: active.data.id, category: 'Labor', description: 'Approved labor', budgeted_amount: 5000 }).throwOnError();
  await admin.from('budget_versions').update({ status: 'Active' }).eq('id', active.data.id).throwOnError();
  const draft = await admin.from('budget_versions').insert({ org_id: orgId, project_id: projectId, name: `Draft ${suffix}`, version: 2, status: 'Draft', currency: 'IDR' }).select('id').single().throwOnError();
  await admin.from('budget_line_items').insert({ org_id: orgId, budget_version_id: draft.data.id, category: 'Labor', description: 'Existing draft line', budgeted_amount: 100 }).throwOnError();
  return { admin, projectId, activeId: active.data.id, draftId: draft.data.id };
}

async function openDraftEditor(page: Page, projectId: string) {
  await pinEnglishLocale(page);
  await signIn(page, 'pm@acme.test');
  await page.goto(`/projects/${projectId}/budget`);
  await page.getByRole('button', { name: 'Edit draft' }).click();
}

// The Draft holds exactly the expected lines at the reviewed total; the Active version and the effective budget are untouched.
async function expectDraftSavedActiveUnchanged(f: Fixture, lineCount: number, totalCents: number) {
  const draftLines = await f.admin.from('budget_line_items').select('category, budgeted_amount, fiscal_year').eq('budget_version_id', f.draftId).throwOnError();
  expect(draftLines.data).toHaveLength(lineCount);
  expect(draftLines.data.reduce((sum, line) => sum + Math.round(Number(line.budgeted_amount) * 100), 0)).toBe(totalCents);
  expect(draftLines.data.every((line) => line.fiscal_year === null)).toBe(true);
  const activeAfter = await f.admin.from('budget_versions').select('status, budget_line_items(budgeted_amount)').eq('id', f.activeId).single().throwOnError();
  expect(activeAfter.data.status).toBe('Active');
  expect(activeAfter.data.budget_line_items.map((line) => Number(line.budgeted_amount))).toEqual([5000]);
  // The effective project budget is the Active version's total; the Draft rows do not move it.
  const effective = await f.admin.rpc('get_project_budget', { p_project_id: f.projectId }).throwOnError();
  expect(Number(effective.data)).toBe(5000);
  const draftAfter = await f.admin.from('budget_versions').select('status').eq('id', f.draftId).single().throwOnError();
  expect(draftAfter.data.status).toBe('Draft');
}

// Two journeys, not one: together they used 16-26 s of the 30 s timeout in CI and timed out on a slower runner; the saved rows are proven in the database, so no reload.
test('AC-009 pasted direct-amount rows are saved to the Draft and the Active budget is unchanged', async ({ page }, testInfo) => {
  const f = await seedProject();
  try {
    await openDraftEditor(page, f.projectId);
    await page.getByRole('button', { name: 'Paste rows' }).click();
    const dialog = page.getByRole('dialog', { name: 'Paste rows' });

    // Direct amounts: column 3 is the amount. Grouped thousands are accepted; the unknown category is mapped by the user.
    await dialog.getByRole('textbox', { name: /Rows pasted from a spreadsheet/ }).fill('Labor\tDesign work\t1,500.50\nSite kit\tCement\t2000');
    await dialog.getByRole('combobox', { name: /Map "Site kit" to/ }).selectOption('Materials');
    await expect(dialog.getByTestId('paste-summary')).toContainText('2 valid, 0 invalid');
    await dialog.getByRole('button', { name: 'Save 2 valid rows' }).click();
    await expect(dialog.getByTestId('paste-result-summary')).toContainText('2 of 2 rows saved.', { timeout: 15_000 });
    await page.screenshot({ path: testInfo.outputPath('paste-direct-saved.png') });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // The open Draft editor re-reads the Draft after the save: the original and the two new lines at the reviewed total.
    const editor = page.getByTestId('budget-draft-editor');
    for (const text of ['Existing draft line', 'Design work', 'Cement']) await expect(editor).toContainText(text);
    await expect(page.getByTestId('budget-edit-total')).toContainText('3,600.50');
    await page.screenshot({ path: testInfo.outputPath('paste-saved-draft.png'), fullPage: true });

    await expectDraftSavedActiveUnchanged(f, 3, 360_050);
  } finally {
    await f.admin.from('projects').update({ archived_at: new Date().toISOString() }).eq('id', f.projectId).throwOnError();
  }
});

test('AC-009 a pasted quantity × rate row is saved to the Draft at the exact product and the Active budget is unchanged', async ({ page }) => {
  const f = await seedProject();
  try {
    await openDraftEditor(page, f.projectId);
    // Quantity × Rate: the product is exact (2.5 × 3.3 = 8.25).
    await page.getByRole('button', { name: 'Paste rows' }).click();
    const dialog = page.getByRole('dialog', { name: 'Paste rows' });
    await dialog.getByRole('textbox', { name: /Rows pasted from a spreadsheet/ }).fill('Equipment\tCrane hire\t2.5\t3.3');
    await dialog.getByRole('combobox', { name: 'Amount column' }).selectOption({ label: 'Not used' });
    await dialog.getByRole('combobox', { name: 'Quantity column' }).selectOption({ label: 'Col 3' });
    await dialog.getByRole('combobox', { name: 'Rate column' }).selectOption({ label: 'Col 4' });
    await expect(dialog.getByRole('radio', { name: 'Use Quantity × Rate' })).toBeChecked();
    await expect(dialog.getByTestId('paste-summary')).toContainText('1 valid, 0 invalid');
    await dialog.getByRole('button', { name: 'Save 1 valid row' }).click();
    await expect(dialog.getByTestId('paste-result-summary')).toContainText('1 of 1 rows saved.', { timeout: 15_000 });
    await dialog.getByRole('button', { name: 'Done' }).click();
    await expect(dialog).toBeHidden();

    // The open Draft editor shows the new line and the reviewed total.
    const editor = page.getByTestId('budget-draft-editor');
    for (const text of ['Existing draft line', 'Crane hire']) await expect(editor).toContainText(text);
    await expect(page.getByTestId('budget-edit-total')).toContainText('108.25');

    await expectDraftSavedActiveUnchanged(f, 2, 10_825);
  } finally {
    await f.admin.from('projects').update({ archived_at: new Date().toISOString() }).eq('id', f.projectId).throwOnError();
  }
});
