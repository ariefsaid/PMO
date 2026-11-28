// @e2e-isolation: self-isolated — creates an Executive login; agent-chat frames are scripted.
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

const admin = serviceClient('AC-ACG-045');
let worker: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  await worker?.cleanup();
  worker = undefined;
});

test('AC-ACG-045 shows one working announcement, tool rows and the thought trace', async ({ page }) => {
  worker = await roleJobUser(admin, 'executive', runId('acg45'));
  const answerRun = runId('acg45-answer');
  await page.route('**/functions/v1/agent-chat', async (route) => {
    const frames = [
      { id: `${answerRun}-step-1`, runId: answerRun, type: 'status', payload: { kind: 'step', label: 'Searching the catalog…' }, createdAt: new Date().toISOString() },
      { id: `${answerRun}-step-2`, runId: answerRun, type: 'status', payload: { kind: 'step', label: 'Reading work orders…' }, createdAt: new Date().toISOString() },
      { id: `${answerRun}-tool-1`, runId: answerRun, type: 'tool', payload: { name: 'find', input: { query: 'work orders' }, result: { count: 1 } }, createdAt: new Date().toISOString() },
      { id: `${answerRun}-tool-2`, runId: answerRun, type: 'tool', payload: { name: 'read', input: { entity: 'work_orders' }, result: { rowCount: 1 } }, createdAt: new Date().toISOString() },
    ];
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      headers: { 'Cache-Control': 'no-cache' },
      body: frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(''),
    });
  });

  await worker.signIn(page);
  await page.getByRole('button', { name: 'Assistant' }).click();
  const panel = page.getByTestId('assistant-panel');
  await expect(panel).toBeVisible({ timeout: 10_000 });
  await panel.getByRole('textbox', { name: /ask a question/i }).fill('Show my work orders');
  await panel.getByRole('textbox', { name: /ask a question/i }).press('Enter');

  await expect(panel.getByRole('status')).toHaveCount(1);
  const toolDisclosure = panel.getByText('2 tool calls');
  await expect(toolDisclosure).toBeVisible();
  await toolDisclosure.click();
  await expect(panel.getByText('Searching', { exact: true })).toBeVisible();
  // The tool row shows its query as a chip; the same words also appear in the prompt and step labels.
  await expect(panel.getByText('work orders', { exact: true })).toBeVisible();
  const thoughtDisclosure = panel.getByText(/Thought for \d+ seconds/);
  await expect(thoughtDisclosure).toBeVisible();
  await thoughtDisclosure.click();
  const tasks = panel.getByRole('list', { name: 'Assistant activity' });
  await expect(tasks.getByText('Searching the catalog')).toBeVisible();
  await expect(tasks.getByText('Reading work orders')).toBeVisible();
});
