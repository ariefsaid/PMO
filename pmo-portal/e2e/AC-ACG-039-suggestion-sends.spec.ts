// @e2e-isolation: self-isolated — creates a disposable Executive login; assistant traffic is scripted.
import { test, expect } from '@playwright/test';
import { runId, serviceClient } from './support/jobFixtures';
import { roleJobUser } from './support/roleJobUser';

test.setTimeout(120_000);

const admin = serviceClient('AC-ACG-039');
const question = 'Which of my projects are behind schedule?';
let worker: Awaited<ReturnType<typeof roleJobUser>> | undefined;

test.afterEach(async () => {
  await worker?.cleanup();
  worker = undefined;
});

test('AC-ACG-039 selecting a suggested question sends it immediately', async ({ page }) => {
  worker = await roleJobUser(admin, 'executive', runId('acg39'));
  let sentGoal: string | undefined;
  await page.route('**/functions/v1/agent-chat', async (route) => {
    const payload = await route.request().postDataJSON();
    sentGoal = payload.messages?.[0]?.content;
    const run = runId('acg39-answer');
    const frames = [
      { id: `${run}-1`, runId: run, type: 'assistant', text: 'I checked the project schedule.', createdAt: new Date().toISOString() },
      { id: `${run}-2`, runId: run, type: 'status', payload: { status: 'completed' }, createdAt: new Date().toISOString() },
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
  await panel.getByRole('button', { name: question }).click();

  await expect.poll(() => sentGoal).toBe(question);
  await expect(panel.getByText('I checked the project schedule.')).toBeVisible();
});
