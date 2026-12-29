// @e2e-isolation: self-isolated — creates its own person, project, tasks and claim, and removes them afterwards.
import { test, expect, type Locator, type Page } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanupAll, need, ORG_ID, PM_ID, runId, serviceClient } from './support/jobFixtures';
import { managedProject } from './support/managedProject';
import { roleJobUser } from './support/roleJobUser';

/**
 * #3566 — an engineer searches My tasks, opens a task on the second page in the side panel, follows its linked claim,
 * and Back returns to the same page of the same search with the same task open. By keyboard on a desktop, and on a phone.
 */
const TASKS = 52;
const TARGET = 51;

test.setTimeout(180_000);

async function taskList(db: SupabaseClient, run: string) {
  const engineer = await roleJobUser(db, 'engineer', `${run}-eng`);
  let project = '';
  const cleanup = async () => {
    if (project) {
      await cleanupAll(db, [
        ['tasks', 'project_id', [project]], ['expense_claims', 'project_id', [project]], ['projects', 'id', [project]],
      ]);
    }
    await engineer.cleanup();
  };
  try {
    project = need('project', await db.from('projects').insert(managedProject(PM_ID, {
      org_id: ORG_ID, name: `${run} project`, status: 'Ongoing Project', currency: 'USD',
    })).select('id').single()).id as string;
    const claim = need('claim', await db.from('expense_claims').insert({
      org_id: ORG_ID, project_id: project, claimant_id: engineer.id, kind: 'claim', currency: 'USD', amount: 40,
      title: `${run} gloves`, status: 'Submitted', submitted_at: new Date().toISOString(),
    }).select('id,title').single()) as { id: string; title: string };
    const nameOf = (n: number) => `${run} task ${String(n).padStart(2, '0')}`;
    need('tasks', await db.from('tasks').insert(Array.from({ length: TASKS }, (_, i) => ({
      org_id: ORG_ID, project_id: project, name: nameOf(i + 1), status: 'To Do', assignee_id: engineer.id,
      end_date: `2030-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      expense_claim_id: i + 1 === TARGET ? claim.id : null,
    }))).select('id'));
    return { engineer, claim, task: nameOf(TARGET), cleanup };
  } catch (error) { await cleanup(); throw error; }
}

/** Move with the Tab key alone until the control has focus, as a person without a mouse does. */
async function tabTo(page: Page, target: Locator, what: string) {
  await expect(target, `${what} is on the screen`).toBeVisible();
  for (let presses = 0; presses < 400; presses += 1) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  throw new Error(`The Tab key never reached ${what}`);
}

for (const way of ['keyboard', 'phone'] as const) {
  test.describe(way === 'keyboard' ? 'by keyboard at 1440 px' : 'on a phone', () => {
    test.use(way === 'keyboard' ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 390, height: 844 }, hasTouch: true });

    test(`#3566 Back from a record opened in a side panel returns to the same task (${way})`, async ({ page }) => {
      const db = serviceClient('#3566 panel return');
      const run = runId('p3566');
      const list = await taskList(db, run);
      const activate = async (target: Locator, what: string) => {
        if (way === 'phone') return target.tap();
        await tabTo(page, target, what);
        await page.keyboard.press('Enter');
      };
      try {
        await list.engineer.signIn(page);
        await page.goto('/my-tasks');
        const search = page.getByRole('searchbox');
        await search.fill(run);
        await expect(page).toHaveURL(new RegExp(`[?&]q=${run}`));
        // The address changes a moment before the list is drawn with it; the task links carry the search once it is.
        await expect(page.locator(`a[href*="q=${run}"]`).first()).toBeVisible();
        await activate(page.getByRole('button', { name: 'Next page' }), 'Next page');
        await expect(page).toHaveURL(/page=2/);
        const row = page.getByRole('link', { name: list.task, exact: true });
        await activate(row, 'the task');
        const panel = page.getByRole('dialog', { name: list.task });
        const related = panel.getByRole('link', { name: /Expense claim/ });
        await expect(related).toBeVisible();
        const place = page.url();
        expect(place, 'the search is still in the address').toContain(`q=${run}`);
        await activate(related, 'the linked claim');
        await expect(page).toHaveURL(new RegExp(`/expenses/${list.claim.id}$`));
        await expect(page.getByRole('heading', { name: list.claim.title })).toBeVisible();

        await page.goBack();
        await expect(page).toHaveURL(place);
        await expect(panel).toBeVisible();
        await expect(related, 'the link that opened the claim has the focus').toBeFocused();
        await expect(related).toBeInViewport();

        if (way === 'keyboard') await page.keyboard.press('Escape');
        else await panel.getByRole('button', { name: 'Close' }).tap();
        await expect(panel).toBeHidden();
        await expect(page).toHaveURL(/page=2/);
        await expect(search).toHaveValue(run);
        await expect(row, 'the task that was open has the focus').toBeFocused();
        await expect(row).toBeInViewport();
      } finally { await list.cleanup(); }
    });
  });
}
