// @e2e-isolation: self-isolated — owns a project, Issued work order and two disposable job-role logins (Project Administrator, Construction Manager); the project and its tasks are deleted in finally.
// JOB-RR1130-S2 (role rights, 2879): the Project Administrator adds a work-order task with proof required; the Construction Manager attaches the proof and closes it.
import { test, expect } from '@playwright/test';
import { dropProject, need, ok, ORG_ID, ownProject, runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';
import { pickComboboxOption } from './helpers';
import { expectJobEvents, installJobTap } from './support/jobAnalytics';

test.setTimeout(150_000);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('JOB-RR1130-S2 a Project Administrator creates a work-order task that needs proof; the Construction Manager closes it', async ({ page }) => {
  const db = serviceClient('JOB-RR1130-S2');
  const run = runId('rr-s2');
  const taskName = `${run} CEP plan`;
  const pa = await roleJobUser(db, 'project_administrator', `${run}-pa`);
  const cm = await roleJobUser(db, 'construction_manager', `${run}-cm`);
  let projectId = ''; let taskId = '';
  try {
    projectId = await ownProject(db, `${run} project`);
    const woId = crypto.randomUUID();
    ok('work order', await db.from('work_orders').insert({ id: woId, org_id: ORG_ID, project_id: projectId, title: `${run} order`, status: 'Issued', wo_number: `WO-${run}`, issued_at: new Date().toISOString(), order_value: 1000, tax_treatment: 'exclusive', tax_amount: 0, currency: 'USD' }));

    await pa.signIn(page);
    await page.goto(`/projects/${projectId}/tasks`);
    await page.getByRole('button', { name: /new task/i }).first().click();
    const form = page.getByRole('dialog');
    await form.getByLabel('Task name').fill(taskName);
    await pickComboboxOption(form, page, /^Work order/, new RegExp(`${run} order`));
    await form.getByLabel('Require proof of completion').check();
    await form.getByRole('button', { name: /create task/i }).click();
    await expect.poll(async () => (await db.from('tasks').select('id, proof_required, work_order_id').eq('project_id', projectId).eq('name', taskName).maybeSingle()).data?.proof_required, { timeout: 20_000 }).toBe(true);
    taskId = need('task', await db.from('tasks').select('id').eq('project_id', projectId).eq('name', taskName).single()).id as string;
    expect((await db.from('tasks').select('work_order_id').eq('id', taskId).single()).data?.work_order_id).toBe(woId);

    await installJobTap(page);
    await cm.signIn(page);
    await page.goto(`/projects/${projectId}/tasks?open=${taskId}`);
    const done = page.getByRole('button', { name: /mark done/i });
    await expect(done).toBeDisabled({ timeout: 20_000 });
    await page.getByTestId('proof-photo-input').setInputFiles({ name: 'cep.png', mimeType: 'image/png', buffer: PNG });
    await expect(page.getByText('cep.png')).toBeVisible({ timeout: 20_000 });
    await expectJobEvents(page, 'CF-PM-6', ['user_job_started']);
    await done.click();
    await expect.poll(async () => (await db.from('tasks').select('status').eq('id', taskId).single()).data?.status, { timeout: 15_000 }).toBe('Done');
    await expectJobEvents(page, 'CF-PM-6', ['user_job_started', 'user_job_done']);
  } finally {
    if (taskId) {
      const { data: proofs } = await db.from('task_proofs').select('file_path').eq('task_id', taskId);
      const paths = (proofs ?? []).map((p) => p.file_path);
      if (paths.length) await db.storage.from('task-proofs').remove(paths);
      await db.from('task_proofs').delete().eq('task_id', taskId);
      await db.from('record_changes').delete().eq('entity_id', taskId);
    }
    if (projectId) {
      ok('task cleanup', await db.from('tasks').delete().eq('project_id', projectId));
      ok('work order cleanup', await db.from('work_orders').delete().eq('project_id', projectId));
      await dropProject(db, projectId);
    }
    await pa.cleanup();
    await cm.cleanup();
  }
});
