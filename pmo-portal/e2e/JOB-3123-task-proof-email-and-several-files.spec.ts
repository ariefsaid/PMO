// @e2e-isolation: self-isolated — owns a project, one task and a disposable project administrator; proofs, task and project deleted in finally.
/** JOB-3123 — a project administrator keeps an email file and a second document as one task's proof (#3123). Goal oracle: both are listed on the task. */
import { test, expect } from '@playwright/test';
import { serviceClient, ownProject, dropProject, uniq, ORG_ID, runId } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

test('JOB-3123 a task keeps an email file and a second document as proof', async ({ page }) => {
  const svc = serviceClient('JOB-3123');
  const sfx = uniq();
  const pa = await roleJobUser(svc, 'project_administrator', runId('t3123'));
  const projectId = await ownProject(svc, `JOB-3123 project ${sfx}`);
  let taskId = '';
  try {
    const { data, error } = await svc.from('tasks').insert({
      org_id: ORG_ID, project_id: projectId, name: `JOB-3123 task ${sfx}`, status: 'In Progress', assignee_id: pa.id, proof_required: true,
    }).select('id').single();
    if (error) throw error;
    taskId = data.id;
    await pa.signIn(page);
    await page.goto(`/projects/${projectId}/tasks?open=${taskId}`);
    await page.getByTestId('proof-document-input').setInputFiles([
      { name: 'invitation.eml', mimeType: 'message/rfc822', buffer: Buffer.from('Subject: Invitation to bid\r\n\r\nPlease bid.') },
      { name: 'terms.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') },
    ]);
    await expect(page.getByText('invitation.eml')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('terms.pdf')).toBeVisible({ timeout: 20_000 });
  } finally {
    if (taskId) {
      const { data: proofs } = await svc.from('task_proofs').select('file_path').eq('task_id', taskId);
      const paths = (proofs ?? []).map((p) => p.file_path);
      if (paths.length) await svc.storage.from('task-proofs').remove(paths);
      await svc.from('task_proofs').delete().eq('task_id', taskId);
      await svc.from('record_changes').delete().eq('entity_id', taskId);
    }
    await dropProject(svc, projectId);
    await pa.cleanup();
  }
});
