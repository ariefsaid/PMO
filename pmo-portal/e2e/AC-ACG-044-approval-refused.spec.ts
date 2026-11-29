// @e2e-isolation: self-isolated — creates an Engineer login; refusal is a scripted database status.
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

const admin = serviceClient('AC-ACG-044');
let worker: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  await worker?.cleanup();
  worker = undefined;
});

function sse(frames: unknown[]): string {
  return frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('');
}

test('AC-ACG-044 shows the database refusal message inside the approved card', async ({ page }) => {
  worker = await roleJobUser(admin, 'engineer', runId('acg44'), 'Engineer');
  let requestCount = 0;
  await page.route('**/functions/v1/agent-chat', async (route) => {
    requestCount += 1;
    const run = runId(`acg44-${requestCount}`);
    const frames = requestCount === 1
      ? [{ id: `${run}-proposal`, runId: run, type: 'status', payload: { status: 'needs-approval', pendingId: 'acg44-pending', actionName: 'submit_material_request', humanSummary: 'Submit material request', structuredArgs: { project: 'North site' } }, createdAt: new Date().toISOString() }]
      : [{ id: `${run}-refused`, runId: run, type: 'status', payload: { status: 'errored', error: 'APPROVAL_REFUSED', kind: 'approval-refused', pendingId: 'acg44-pending', message: 'The request is no longer available.' }, createdAt: new Date().toISOString() }];
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      headers: { 'Cache-Control': 'no-cache' },
      body: sse(frames),
    });
  });

  await worker.signIn(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const panel = page.getByTestId('assistant-panel');
  await expect(panel).toBeVisible({ timeout: 10_000 });
  await panel.getByRole('textbox', { name: /ask a question/i }).fill('Submit this material request');
  await panel.getByRole('textbox', { name: /ask a question/i }).press('Enter');
  await expect(panel.getByRole('button', { name: 'Approve' })).toBeVisible();
  await panel.getByRole('button', { name: 'Approve' }).click();

  const refusal = panel.getByRole('alert');
  await expect(refusal).toHaveText('The request is no longer available.');
  await expect(panel.getByText('Something went wrong')).not.toBeVisible();
  await expect(panel.getByRole('button', { name: 'Approve' })).not.toBeVisible();
});
