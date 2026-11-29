// @e2e-isolation: self-isolated — owns a project, a task and three disposable job-role logins (manager, QS, supervisor); all deleted in afterEach.
/** JOB-3193 — a Project Manager finds the right person for a task by typing their role name.
 *  The picker names each person by job role (not the access level "Engineer"), so "Quantity Surveyor" finds the QS only. */
import { test, expect } from '@playwright/test';
import { serviceClient, ownProject, dropProject, uniq, runId } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(180_000);

const admin = serviceClient('JOB-3193');
let projectId = '';
const people: Awaited<ReturnType<typeof roleJobUser>>[] = [];

test.afterEach(async () => {
  if (projectId) await dropProject(admin, projectId);
  for (const person of people.splice(0)) await person.cleanup();
  projectId = '';
});

test('JOB-3193 a project manager assigns a task to the person found by role name', async ({ page }) => {
  const sfx = uniq();
  const name = `JOB-3193 task ${sfx}`;
  const qsName = runId('qs3193');
  const supName = runId('sup3193');
  const manager = await roleJobUser(admin, 'project_manager', runId('pm3193'));
  const qs = await roleJobUser(admin, 'quantity_surveyor', qsName);
  const sup = await roleJobUser(admin, 'site_supervisor', supName);
  people.push(manager, qs, sup);
  projectId = await ownProject(admin, `JOB-3193 project ${sfx}`, manager.id);

  await manager.signIn(page);
  await page.goto(`/projects/${projectId}/tasks`);
  await page.getByRole('button', { name: /new task/i }).first().click();
  const dialog = page.getByRole('dialog', { name: /new task/i });
  await dialog.getByLabel(/task name/i).fill(name);

  await dialog.getByRole('combobox', { name: /assignee/i }).click();
  await page.getByRole('combobox', { name: /search/i }).fill('Quantity Surveyor');
  const listbox = page.getByRole('listbox');
  // The QS shows under their role name, and the supervisor is filtered out.
  const qsOption = listbox.getByRole('option', { name: new RegExp(qsName) });
  await expect(qsOption).toBeVisible({ timeout: 15_000 });
  await expect(qsOption).toContainText('Quantity Surveyor');
  await expect(listbox.getByRole('option', { name: new RegExp(supName) })).toHaveCount(0);
  await qsOption.click();

  await dialog.getByRole('button', { name: /create task/i }).click();
  await expect(dialog).toBeHidden({ timeout: 15_000 });
  await expect(page.getByRole('button', { name: `Open task ${name}`, exact: true })).toBeVisible({ timeout: 15_000 });

  const { data } = await admin.from('tasks').select('assignee_id').eq('project_id', projectId).eq('name', name).single();
  expect(data?.assignee_id).toBe(qs.id);
});
