// @e2e-isolation: self-isolated — creates an Engineer login; assistant proposals are scripted.
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

const admin = serviceClient('AC-ACG-040');
let worker: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  await worker?.cleanup();
  worker = undefined;
});

function sse(frames: unknown[]): string {
  return frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('');
}

test('AC-ACG-040 Engineer reviews one proposal and denies the next', async ({ page }) => {
  worker = await roleJobUser(admin, 'engineer', runId('acg40'), 'Engineer');
  let proposal = 0;
  await page.route('**/functions/v1/agent-chat', async (route) => {
    const body = route.request().postDataJSON() as { decision?: { verdict?: string; pendingId?: string } };
    if (body.decision) {
      const pendingId = body.decision.pendingId ?? 'approval-pending-unknown';
      const run = runId(body.decision.verdict === 'approve' ? 'acg40-approved' : 'acg40-denied');
      const decision = body.decision.verdict === 'approve' ? 'approved' : 'rejected';
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        headers: { 'Cache-Control': 'no-cache' },
        body: sse([
          ...(decision === 'approved' ? [{ id: `${run}-tool`, runId: run, type: 'tool', payload: { name: 'submit_material_request', pendingId, input: {}, result: { result: 'Request submitted.' } }, createdAt: new Date().toISOString() }] : []),
          { id: `${run}-resolved`, runId: run, type: 'system', text: decision, payload: { event: 'write_resolved', decision, actionName: 'submit_material_request', pendingId }, createdAt: new Date().toISOString() },
          { id: `${run}-answer`, runId: run, type: 'assistant', text: decision === 'approved' ? 'The request was submitted. [Open material request](/material-requests/11111111-1111-4111-8111-111111111111)' : 'The request was not submitted.', createdAt: new Date().toISOString() },
          { id: `${run}-done`, runId: run, type: 'status', payload: { status: 'completed' }, createdAt: new Date().toISOString() },
        ]),
      });
      return;
    }

    proposal += 1;
    const run = runId(`acg40-proposal-${proposal}`);
    const pendingId = `acg40-pending-${proposal}`;
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      headers: { 'Cache-Control': 'no-cache' },
      body: sse([{
        id: `${run}-proposal`,
        runId: run,
        type: 'status',
        payload: {
          status: 'needs-approval',
          pendingId,
          actionName: 'submit_material_request',
          humanSummary: `Submit material request ${proposal}`,
          structuredArgs: { project: 'North site', title: `Materials for phase ${proposal}`, lines: [{ quantity: proposal }] },
        },
        createdAt: new Date().toISOString(),
      }]),
    });
  });

  await worker.signIn(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const panel = page.getByTestId('assistant-panel');
  await expect(panel).toBeVisible({ timeout: 10_000 });
  const composer = panel.getByRole('textbox', { name: /ask a question/i });

  await composer.fill('Submit this material request');
  await composer.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Submit material request 1' })).toBeVisible();
  await expect(panel.getByText('North site')).toBeVisible();
  await panel.getByRole('button', { name: 'Approve' }).click();
  await expect(composer).toBeFocused();
  await expect(panel.getByText('The request was submitted.')).toBeVisible();
  await panel.getByRole('link', { name: 'Open material request' }).click();
  await expect(page).toHaveURL(/\/material-requests\/11111111-1111-4111-8111-111111111111$/);

  await page.getByRole('button', { name: 'Assistant' }).click();
  await expect(panel).toBeVisible();
  await composer.fill('Submit the next material request');
  await composer.press('Enter');
  await expect(panel.getByRole('heading', { name: 'Submit material request 2' })).toBeVisible();
  await panel.getByRole('button', { name: 'Deny' }).click();
  await expect(composer).toBeFocused();
  await expect(panel.getByText('The request was not submitted.')).toBeVisible();
});
