// @e2e-isolation: self-isolated — service-role seeds one uniquely named parent project and an overdue task under it assigned to engineer@acme.test, and deletes the task, its ledger rows, its notification and the project in afterAll; the sender is pm@acme.test.
/**
 * AC-RMD-024 — Given the project manager sends a reminder about an overdue task assigned to the site engineer (the exact
 * RPC an approved remind_overdue chip calls; the edge runtime does not run here, see AC-AAN-036's MECHANISM note),
 * When the site engineer signs in, Then the bell shows an unread reminder naming the task and opening it lands on My tasks.
 */
import { test, expect } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { loadEnv } from 'vite';
import { SEED_PASSWORD, requireServiceRoleKey, signIn } from './helpers';
import { inDays } from './support/jobJourney';
import { ownProject, dropProject, uniq, ORG_ID } from './support/jobFixtures';
import { requireMatchingLocalSupabaseUrls } from '../src/lib/testing/localSupabaseUrl';

// House pattern: AC-IMP-090-site-imprest-journey.spec.ts.
const VITE_ENV = loadEnv('development', process.cwd(), 'VITE_');
const URL_ = requireMatchingLocalSupabaseUrls(
  process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL,
  process.env.VITE_SUPABASE_URL ?? VITE_ENV.VITE_SUPABASE_URL,
);
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? VITE_ENV.VITE_SUPABASE_ANON_KEY ?? '';
const TASK_NAME = `AC-RMD-024 overdue task ${Date.now()}`;
let taskId = '';
/** The parent project this attempt owns; created with the task, deleted in afterAll. */
let projectId = '';
const adminClient = () => {
  const key = requireServiceRoleKey();
  if (!key) throw new Error('AC-RMD-024 needs the service-role key: run it via scripts/e2e-local.sh, which exports it');
  return createClient(URL_, key, { auth: { persistSession: false } });
};

test.beforeAll(async () => {
  const admin = adminClient();
  const { data: eng } = await admin.from('profiles').select('id, org_id').eq('email', 'engineer@acme.test').single();
  if (eng!.org_id !== ORG_ID) throw new Error(`AC-RMD-024: engineer@acme.test is not in the seed org ${ORG_ID}`);
  // #3428: own the parent project. Picking ANY unarchived org project (`limit(1)`) could land the
  // task in another journey's temporary project, whose cleanup deletes this task mid-journey.
  projectId = await ownProject(admin, `AC-RMD-024 project ${uniq()}`);
  const due = inDays(-5); // overdue by the organisation's calendar, which is what the reminder screen reads
  const { data: task } = await admin.from('tasks').insert({
    org_id: ORG_ID, project_id: projectId, name: TASK_NAME, status: 'In Progress', end_date: due, assignee_id: eng!.id,
  }).select('id, project_id').single();
  if (task!.project_id !== projectId) {
    throw new Error(`AC-RMD-024: seeded task landed in ${task!.project_id}, not the project this attempt created (${projectId})`);
  }
  taskId = task!.id;
});

test.afterAll(async () => {
  if (!taskId && !projectId) return;
  const admin = adminClient();
  if (taskId) {
    await admin.from('notifications').delete().eq('metadata->entity->>id', taskId);
    await admin.from('task_reminders').delete().eq('task_id', taskId);
    await admin.from('tasks').delete().eq('id', taskId);
    taskId = '';
  }
  if (projectId) await dropProject(admin, projectId, ['tasks']);
});

test('AC-RMD-024 a confirmed reminder reaches the assignee and opens My tasks', async ({ page }) => {
  if (!ANON_KEY) throw new Error('AC-RMD-024 needs the anon key: run it via scripts/e2e-local.sh');
  const pm = createClient(URL_, ANON_KEY, { auth: { persistSession: false } });
  const signedIn = await pm.auth.signInWithPassword({ email: 'pm@acme.test', password: SEED_PASSWORD });
  expect(signedIn.error).toBeNull();
  const { data, error } = await pm.rpc('send_task_reminders', { p_task_ids: [taskId] });
  expect(error).toBeNull();
  expect((data as { items: Array<{ outcome: string }> }).items[0].outcome).toBe('sent');

  await signIn(page, 'engineer@acme.test');
  const bell = page.getByRole('button', { name: /notifications, [1-9]\d* unread/i });
  await expect(bell).toBeVisible({ timeout: 10_000 });
  await bell.click();
  const item = page.getByRole('list', { name: 'Notifications' }).getByText(new RegExp(TASK_NAME));
  await expect(item).toBeVisible();
  await item.click();
  await expect(page).toHaveURL(/\/my-tasks/);
});
