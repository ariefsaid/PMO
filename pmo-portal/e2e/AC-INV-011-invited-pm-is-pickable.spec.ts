// @e2e-isolation: self-isolated — a fresh invite address (Date.now()) and one project named with the prefix "E2E INV-011 "; afterEach service-role-deletes that project and retires the invited account (retireProfile; the end-of-run sweep deletes it). Skips unless SUPABASE_FUNCTIONS_URL is set (the invite is a real edge function call).
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { signIn, pickComboboxOption, requireServiceRoleKey } from './helpers';
import { retireProfile } from './support/jobRole';

/**
 * #3486 (client QA PMO-004) — an Admin invites a project manager by name, then names that person as the
 * Project manager of a new project. Before the fix the invite saved no name, so the picker showed a
 * blank option and a search found nothing.
 */

const ADMIN = 'admin@acme.test';
const SEED_ORG = '00000000-0000-0000-0000-000000000001';
const NAME_PREFIX = 'E2E INV-011 ';
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';

function adminClient() {
  if (!['127.0.0.1', 'localhost'].includes(new URL(SUPABASE_URL).hostname)) throw new Error('AC-INV-011 cleanup requires the local Supabase stack');
  const key = requireServiceRoleKey();
  if (!key) throw new Error('AC-INV-011 requires the local Supabase service role key; run through scripts/e2e-local.sh');
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
}

const run = Date.now();
const email = `ac-inv-011-${run}@invite.test`;
const personName = `Invited Manager ${run}`;

test.setTimeout(120_000);
test.afterEach(async () => {
  const db = adminClient();
  await db.from('projects').delete().eq('org_id', SEED_ORG).like('name', `${NAME_PREFIX}%`);
  const { data } = await db.from('profiles').select('id').eq('email', email);
  // A new Project Manager in the shared seed org can receive other journeys' notices: retire, never delete here.
  for (const row of data ?? []) retireProfile(row.id);
});

const EDGE_RUNTIME_SERVED = Boolean(process.env.SUPABASE_FUNCTIONS_URL);
(EDGE_RUNTIME_SERVED ? test : test.skip)(
  'AC-INV-011: an Admin invites a project manager by name and names them Project manager of a new project',
  async ({ page }) => {
    const projectName = `${NAME_PREFIX}${run}`;
    await signIn(page, ADMIN);
    await page.goto('/administration');
    await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });

    // 1 — Invite the person with their name and the Project Manager access level (or job role).
    await page.getByRole('button', { name: /invite user/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/full name/i).fill(personName);
    await dialog.getByLabel(/email/i).fill(email);
    const jobRole = dialog.getByRole('combobox', { name: /job role/i });
    if (await jobRole.count()) await pickComboboxOption(dialog, page, /job role/i, /^Project Manager/, 'Project Manager');
    else await dialog.getByLabel(/access level/i).selectOption('Project Manager');
    const response = page.waitForResponse((r) => r.url().includes('/functions/v1/admin-invite-user') && r.request().method() === 'POST', { timeout: 30_000 });
    await dialog.getByRole('button', { name: /invite user/i }).click();
    expect((await response).ok()).toBeTruthy();
    await expect(page.locator('table tbody tr').filter({ hasText: email })).toBeVisible({ timeout: 15_000 });

    // 2 — A new project, with the invited person found by name in the Project manager picker.
    await page.goto('/projects');
    await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 20_000 });
    await page.getByRole('button', { name: /new project/i }).first().click();
    await page.getByLabel(/project name/i).fill(projectName);
    await pickComboboxOption(page, page, /client company/i, /^Meridian Steelworks/);
    await pickComboboxOption(page, page, /^Project manager/, new RegExp(personName), personName);
    await page.getByRole('button', { name: /^Create project$/i }).click();
    await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u, { timeout: 15_000 });

    // GOAL: the saved project names the invited person as its manager.
    const db = adminClient();
    const { data: invited } = await db.from('profiles').select('id, full_name').eq('email', email).single();
    expect(invited?.full_name).toBe(personName);
    const { data: project } = await db.from('projects').select('project_manager_id').eq('name', projectName).single();
    expect(project?.project_manager_id).toBe(invited?.id);
  },
);
