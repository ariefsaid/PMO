// @e2e-isolation: self-isolated — a fresh invite address and a disposable nameless Project Manager login (both fictional, example addresses), projects and one person named with the prefix "E2E INV-012 "; afterEach service-role-deletes those rows and retires both accounts (retireProfile; the end-of-run sweep deletes them). Skips unless SUPABASE_FUNCTIONS_URL is set (the invite is a real call to the local admin-invite-user edge function; no external mail is sent).
import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { signIn, pickComboboxOption, requireServiceRoleKey } from './helpers';
import { jobRoleUser, retireProfile } from './support/jobRole';

/**
 * #3486 follow-up — a newly invited Project Manager and a historical Project Manager with no saved name are both found
 * by email, in the People "App user" picker and in the new-project "Project manager" picker, and the saved choice
 * reads the same after the page is reloaded and the form is reopened.
 */

const ADMIN = 'admin@acme.test';
const SEED_ORG = '00000000-0000-0000-0000-000000000001';
const PREFIX = 'E2E INV-012 ';
const SUPABASE_URL = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL ?? 'http://127.0.0.1:54321';

function adminClient() {
  if (!['127.0.0.1', 'localhost'].includes(new URL(SUPABASE_URL).hostname)) throw new Error('AC-INV-012 cleanup requires the local Supabase stack');
  const key = requireServiceRoleKey();
  if (!key) throw new Error('AC-INV-012 requires the local Supabase service role key; run through scripts/e2e-local.sh');
  return createClient(SUPABASE_URL, key, { auth: { persistSession: false } });
}

const run = Date.now();
const invitedEmail = `ac-inv-012-new-${run}@invite.test`;
// Not "Invited Manager": AC-INV-011 runs beside this test and searches for that name.
const invitedName = `Named Invitee ${run}`;
const historicalRun = `ac-inv-012-hist-${run}`;
const historicalEmail = `${historicalRun}@example.test`;

test.setTimeout(180_000);
const cleanups: Array<() => Promise<void> | void> = [];
test.afterEach(async () => {
  const db = adminClient();
  await db.from('projects').delete().eq('org_id', SEED_ORG).like('name', `${PREFIX}%`);
  await db.from('people').delete().eq('org_id', SEED_ORG).like('name', `${PREFIX}%`);
  const { data } = await db.from('profiles').select('id').in('email', [invitedEmail, historicalEmail]);
  for (const row of data ?? []) retireProfile(row.id);
  for (const fn of cleanups.splice(0)) await fn();
});

const exact = (text: string) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));

// The search is by email. The option shows the saved name, or the email when the person has no name.
async function pickProjectManagerByEmail(page: Page, projectName: string, email: string, shown: string) {
  await page.goto('/projects');
  await expect(page.getByTestId('projects-loading')).not.toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: /new project/i }).first().click();
  await page.getByLabel(/project name/i).fill(projectName);
  await pickComboboxOption(page, page, /client company/i, /^Meridian Steelworks/);
  // The search is by email: a person with no saved name is still named by their email, never blank or an id.
  await pickComboboxOption(page, page, /^Project manager/, exact(shown), email);
  await page.getByRole('button', { name: /^Create project$/i }).click();
  await expect(page).toHaveURL(/\/projects\/[0-9a-f-]{36}$/u, { timeout: 15_000 });
}

const EDGE_RUNTIME_SERVED = Boolean(process.env.SUPABASE_FUNCTIONS_URL);
(EDGE_RUNTIME_SERVED ? test : test.skip)(
  'AC-INV-012: a newly invited and a historical nameless Project Manager are found by email in People and the Project manager picker, saved and reopened',
  async ({ page }) => {
    // A historical manager: an active Project Manager whose profile has no saved name (what an invitation saved before #3486).
    const historical = await jobRoleUser({ jobRole: 'project_manager', run: historicalRun, displayName: '' });
    cleanups.push(() => historical.removeLogin());

    await signIn(page, ADMIN);
    await page.goto('/administration');
    await expect(page.getByTestId('liststate-loading')).toHaveCount(0, { timeout: 20_000 });

    // 1 — A new invitation carries the typed full name into the saved profile.
    await page.getByRole('button', { name: /invite user/i }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/full name/i).fill(invitedName);
    await dialog.getByLabel(/email/i).fill(invitedEmail);
    const jobRole = dialog.getByRole('combobox', { name: /job role/i });
    if (await jobRole.count()) await pickComboboxOption(dialog, page, /job role/i, /^Project Manager/, 'Project Manager');
    else await dialog.getByLabel(/access level/i).selectOption('Project Manager');
    const response = page.waitForResponse((r) => r.url().includes('/functions/v1/admin-invite-user') && r.request().method() === 'POST', { timeout: 30_000 });
    await dialog.getByRole('button', { name: /invite user/i }).click();
    expect((await response).ok()).toBeTruthy();
    const db = adminClient();
    const { data: invited } = await db.from('profiles').select('id, full_name').eq('email', invitedEmail).single();
    expect(invited?.full_name).toBe(invitedName);

    // 2 — People: both accounts are found by email in "App user (optional)", saved, then reopened.
    for (const [index, account] of [[0, { email: invitedEmail, id: invited?.id }], [1, { email: historicalEmail, id: historical.id }]] as const) {
      const personName = `${PREFIX}${run} ${index}`;
      // The people register is its own list under HR; Administration only links to it.
      await page.goto('/people');
      await page.getByRole('button', { name: /add person/i }).first().click();
      const form = page.getByRole('dialog');
      await form.getByLabel(/^name/i).fill(personName);
      await pickComboboxOption(form, page, /app user/i, exact(index === 0 ? invitedName : historicalEmail), account.email);
      await form.getByRole('button', { name: /save person/i }).click();
      await expect(form).toBeHidden({ timeout: 15_000 });
      const { data: person } = await db.from('people').select('profile_id').eq('name', personName).single();
      expect(person?.profile_id).toBe(account.id);
      // Reopen from the list: the linked account reads by name or email, never by id.
      await page.reload();
      await page.getByRole('row', { name: new RegExp(personName) }).getByRole('button', { name: /row actions/i }).click();
      await page.getByRole('menuitem', { name: /edit/i }).first().click();
      const reopened = page.getByRole('dialog').getByRole('combobox', { name: /app user/i });
      await expect(reopened).toContainText(index === 0 ? invitedName : historicalEmail);
      await expect(reopened).not.toContainText(account.id ?? 'unreachable-id');
      await page.keyboard.press('Escape');
    }

    // 3 — Project manager picker: each account is found by email and the saved project names it, also after a reload.
    for (const [index, account] of [[0, { email: invitedEmail, id: invited?.id, shown: invitedName }], [1, { email: historicalEmail, id: historical.id, shown: historicalEmail }]] as const) {
      const projectName = `${PREFIX}${run} P${index}`;
      await pickProjectManagerByEmail(page, projectName, account.email, account.shown);
      const { data: project } = await db.from('projects').select('project_manager_id').eq('name', projectName).single();
      expect(project?.project_manager_id).toBe(account.id);
      await page.reload();
      await page.getByRole('button', { name: /^edit/i }).first().click();
      const manager = page.getByRole('dialog').getByRole('combobox', { name: /^Project manager/ });
      await expect(manager).toContainText(account.shown);
      await page.keyboard.press('Escape');
    }
  },
);
