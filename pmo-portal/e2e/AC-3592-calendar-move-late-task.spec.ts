// @e2e-isolation: self-isolated — service-role inserts its own project and late task and deletes both; no shared seed row is touched.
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

const svcKey = requireServiceRoleKey();
if (!svcKey) {
  throw new Error('AC-3592: SUPABASE_SERVICE_ROLE_KEY is required for this owning journey (local fixture dependency) - it must not silently skip.');
}
const admin = createClient(SUPABASE_URL, svcKey, { auth: { persistSession: false } });

let PROJECT_ID: string;
let TASK_ID: string;
let TASK: string;

test.beforeEach(async () => {
  PROJECT_ID = crypto.randomUUID();
  TASK_ID = crypto.randomUUID();
  TASK = `Calendar move ${crypto.randomUUID().slice(0, 8)}`;
  const { error: projectError } = await admin.from('projects').insert(managedProject(PM_ID, {
    id: PROJECT_ID, org_id: ORG_ID, name: `Calendar 3592 ${TASK}`, status: 'Ongoing Project',
    currency: 'USD', contract_value: 0, tax_treatment: 'exclusive', tax_amount: 0,
  }));
  if (projectError) throw new Error(`AC-3592 seed project failed: ${projectError.message}`);
  const { error } = await admin.from('tasks').insert({
    id: TASK_ID, org_id: ORG_ID, project_id: PROJECT_ID, name: TASK, status: 'In Progress', end_date: DUE,
  });
  if (error) throw new Error(`AC-3592 seed task failed: ${error.message}`);
});

test.afterEach(async () => {
  await admin.from('record_changes').delete().eq('entity_id', TASK_ID);
  await admin.from('tasks').delete().eq('id', TASK_ID);
  await admin.from('record_changes').delete().eq('entity_id', PROJECT_ID);
  await admin.from('projects').delete().eq('id', PROJECT_ID);
});

test('AC-3592 PM opens a late task from the calendar, moves its date in the drawer, and it persists', async ({ page }) => {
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
