// @e2e-isolation: self-isolated — service-role inserts its own project, late task and phases and deletes them; no shared seed row is touched.
import { managedProject } from './support/managedProject';
import { PM_ID } from './support/jobFixtures';
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { pinEnglishLocale, requireServiceRoleKey, signIn, waitForFonts } from './helpers';

// AC-3592 (#2556, #3592): a project manager opens a late task from the calendar, moves its due date
// in the drawer, and the saved date is still shown after a reload. Real browser, real DB.
// The task is due on a fixed past day, so it is late whatever day the suite runs.

test.setTimeout(120_000);

const ORG_ID = '00000000-0000-0000-0000-000000000001';
const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321';
const DUE = '2025-11-03';
const MOVED = '2025-11-20';
const PHASE_DUE = '2025-11-19';

const svcKey = requireServiceRoleKey();
if (!svcKey) {
  throw new Error('AC-3592: SUPABASE_SERVICE_ROLE_KEY is required for this owning journey (local fixture dependency) - it must not silently skip.');
}
const admin = createClient(SUPABASE_URL, svcKey, { auth: { persistSession: false } });

let PROJECT_ID: string;
let TASK_ID: string;
let TASK: string;
let PHASE_ID: string;
let PHASE: string;

test.beforeEach(async () => {
  PROJECT_ID = crypto.randomUUID();
  TASK_ID = crypto.randomUUID();
  TASK = `Calendar move ${crypto.randomUUID().slice(0, 8)}`;
  const { error: projectError } = await admin.from('projects').insert(managedProject(PM_ID, {
    id: PROJECT_ID, org_id: ORG_ID, name: `Calendar 3592 ${TASK}`, status: 'Ongoing Project',
    currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
  }));
  if (projectError) throw new Error(`AC-3592 seed project failed: ${projectError.message}`);
});

/** Only the task journey seeds a task: the journeys run side by side, and a third task on one day folds into "+N more". */
async function seedTask(): Promise<void> {
  const { error } = await admin.from('tasks').insert({
    id: TASK_ID, org_id: ORG_ID, project_id: PROJECT_ID, name: TASK, status: 'In Progress', end_date: DUE,
  });
  if (error) throw new Error(`AC-3592 seed task failed: ${error.message}`);
}

test.afterEach(async () => {
  await admin.from('record_changes').delete().eq('entity_id', TASK_ID);
  await admin.from('tasks').delete().eq('id', TASK_ID);
  await admin.from('project_milestones').delete().eq('project_id', PROJECT_ID);
  await admin.from('record_changes').delete().eq('entity_id', PROJECT_ID);
  await admin.from('projects').delete().eq('id', PROJECT_ID);
});

test('AC-3592 PM opens a late task from the calendar, moves its date in the drawer, and it persists', async ({ page }) => {
  await seedTask();
  await pinEnglishLocale(page);
  await signIn(page, 'pm@acme.test');
  await page.goto(`/calendar?date=${DUE}`);
  await waitForFonts(page);

  const chip = page.getByRole('button', { name: new RegExp(TASK) }).first();
  await expect(chip).toBeVisible({ timeout: 20_000 });
  await expect(chip).toContainText(/Late \d+ days/);
  await chip.click();

  const drawer = page.getByRole('dialog', { name: TASK });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText(/Late \d+ days/)).toBeVisible();
  const field = drawer.getByLabel('Move the due date to');
  await field.fill('20 Nov 2025');
  await field.press('Tab');
  await drawer.getByRole('button', { name: /^Move to 20 Nov/ }).click();
  await expect(drawer).toBeHidden({ timeout: 15_000 });

  await page.goto(`/calendar?date=${MOVED}`);
  await waitForFonts(page);
  const movedChip = page.getByRole('button', { name: new RegExp(TASK) }).first();
  await expect(movedChip).toBeVisible({ timeout: 20_000 });
  const cell = page.locator(`[data-slot="event-calendar-month-cell"]`, { has: movedChip });
  await expect(cell.getByText('20', { exact: true })).toBeVisible();
  await movedChip.click();
  await expect(page.getByRole('dialog', { name: TASK }).getByText('20 Nov 2025')).toBeVisible();
});

/** Only the phase journeys seed phases: a phase chip also names the project, so it would match the task's name. */
async function seedPhases(): Promise<void> {
  PHASE_ID = crypto.randomUUID();
  PHASE = `Phase ${TASK}`;
  // The late phase sits below ten others, and a far one makes the work span today: the timeline would open on today.
  const phase = (id: string, name: string, target_date: string, sort_order: number) => ({ id, org_id: ORG_ID, project_id: PROJECT_ID, name, target_date, sort_order, weight: 1 });
  const { error: phaseError } = await admin.from('project_milestones').insert([
    ...Array.from({ length: 10 }, (_, i) => phase(crypto.randomUUID(), `Far ${i} ${TASK}`, '2031-01-15', i)),
    phase(PHASE_ID, PHASE, PHASE_DUE, 20),
  ]);
  if (phaseError) throw new Error(`AC-3592 seed phases failed: ${phaseError.message}`);
}

// The phase is late too. Its two ways out of the calendar differ by width: the timeline needs a wide screen.
test('AC-3592 with the keyboard, a PM opens a phase on the timeline at that phase and comes back to it', async ({ page }) => {
  await seedPhases();
  await page.setViewportSize({ width: 1440, height: 900 });
  await pinEnglishLocale(page);
  await signIn(page, 'pm@acme.test');
  await page.goto(`/calendar?date=${DUE}&view=agenda`);
  await waitForFonts(page);

  const entry = page.getByRole('button', { name: new RegExp(PHASE) }).first();
  await expect(entry).toBeVisible({ timeout: 20_000 });
  await entry.focus();
  await page.keyboard.press('Enter');
  const open = page.getByRole('dialog', { name: PHASE }).getByRole('button', { name: 'Open phase' });
  await expect(open).toBeVisible();
  await expect(async () => {
    await page.keyboard.press('Tab');
    await expect(open).toBeFocused({ timeout: 200 });
  }).toPass({ timeout: 10_000 });
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL(new RegExp(`/projects/${PROJECT_ID}/tasks\\?view=timeline&open=${PHASE_ID}`));
  const mark = page.locator(`[data-gantt-row-id="milestone-target:${PHASE_ID}"] [data-slot=gantt-bar]`);
  await expect(mark).toBeInViewport({ timeout: 20_000 });

  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/calendar\\?date=${DUE}&view=agenda`));
  await expect(entry).toBeFocused({ timeout: 20_000 });
});

test('AC-3592 on a phone, a PM reads the phase, comes back to the chosen day, and changes the phase date', async ({ page }) => {
  await seedPhases();
  await page.setViewportSize({ width: 390, height: 844 });
  await pinEnglishLocale(page);
  await signIn(page, 'pm@acme.test');
  await page.goto(`/calendar?date=${DUE}&view=month`);
  await waitForFonts(page);

  const day = page.getByRole('button', { name: /^Wednesday, 19 November 2025/ });
  await day.click({ timeout: 20_000 });
  const entry = page.getByRole('button', { name: new RegExp(PHASE) }).first();
  const openPhase = async () => {
    await entry.click();
    await page.getByRole('dialog', { name: PHASE }).getByRole('button', { name: 'Open phase' }).click();
    await expect(page).toHaveURL(new RegExp(`/projects/${PROJECT_ID}\\?open=${PHASE_ID}`));
  };
  await openPhase();
  const row = page.getByRole('region', { name: 'Phase timeline' }).getByRole('row', { name: new RegExp(PHASE) });
  const update = page.getByRole('button', { name: 'Update phases', exact: true });
  await expect(row).toBeFocused({ timeout: 20_000 });
  await expect(row).toBeInViewport({ ratio: 1 });
  await expect(row).toContainText('19 Nov 2025');
  await expect(update).toBeInViewport({ ratio: 1 });

  await page.goBack();
  await expect(day).toHaveAttribute('aria-pressed', 'true', { timeout: 20_000 });
  await expect(entry).toBeFocused({ timeout: 20_000 });

  // The form, with the keyboard.
  await openPhase();
  await expect(row).toBeFocused({ timeout: 20_000 });
  await update.focus();
  await page.keyboard.press('Enter');
  const edit = page.getByRole('button', { name: `Edit progress for ${PHASE}` });
  await expect(edit).toBeInViewport({ ratio: 1 });
  await edit.focus();
  await page.keyboard.press('Enter');
  const form = page.getByRole('dialog');
  await form.getByLabel(/^Target date/).fill('27 Nov 2025');
  await page.keyboard.press('Tab');
  await form.getByRole('button', { name: /^Save/ }).press('Enter');
  await expect(form).toBeHidden({ timeout: 15_000 });
  await expect(edit).toBeFocused();
  await expect.poll(async () => (await admin.from('project_milestones').select('target_date').eq('id', PHASE_ID).single()).data?.target_date).toBe('2025-11-27');
  await page.getByRole('region', { name: 'Phase timeline' }).getByRole('button', { name: 'Done', exact: true }).press('Enter');
  await expect(update).toBeFocused();
  await expect(row).toContainText('27 Nov 2025');
});
