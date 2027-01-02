import { expect, type Page } from '@playwright/test';

type JobEvent = { event: string; properties: Record<string, unknown> };

export async function installJobTap(page: Page): Promise<void> {
  await page.addInitScript(() => { (window as unknown as { __pmoAnalyticsTap: JobEvent[] }).__pmoAnalyticsTap = []; });
}

export async function expectJobEvents(page: Page, id: string, expected: string[]): Promise<void> {
  const read = () => page.evaluate((jobId) => ((window as unknown as { __pmoAnalyticsTap?: JobEvent[] }).__pmoAnalyticsTap ?? [])
    .filter((item) => item.properties.job_id === jobId), id);
  await expect.poll(async () => (await read()).map((item) => item.event), { timeout: 20_000 }).toEqual(expected);
  const events = await read();
  for (const item of events) {
    if (item.event === 'user_job_started') expect(item.properties).toEqual({ job_id: id });
    if (item.event === 'user_job_done') expect(item.properties).toEqual({ job_id: id, duration_ms: expect.any(Number) });
  }
}

/**
 * Press save and hold the job's save request (a POST, or `method`, to `/rest/v1/<path>`) before the server gets it. The jobs have
 * their `starts` before the press (`startsBefore` differs only where the press itself starts the job). While the save waits there
 * is no done; the done follows only once the save is let go. With `passFirst`, that many saves go through first and the next is held:
 * it proves that the done of several saves waits for the last one.
 */
export async function expectDoneOnlyAfterSave(
  page: Page,
  jobs: string | string[],
  path: string,
  save: () => Promise<void>,
  { method = 'POST', starts = 1, startsBefore = starts, passFirst = 0, whileHeld }: { method?: string; starts?: number; startsBefore?: number; passFirst?: number; whileHeld?: () => Promise<void> } = {},
): Promise<void> {
  const ids = [jobs].flat();
  const started = Array<string>(starts).fill('user_job_started');
  for (const id of ids) await expectJobEvents(page, id, started.slice(0, startsBefore));
  let release = () => {};
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let sent = 0;
  await page.route((url) => url.pathname === `/rest/v1/${path}`, async (route) => {
    if (route.request().method() === method) { sent += 1; if (sent > passFirst) await gate; }
    await route.continue();
  });
  await save();
  await expect.poll(() => sent, { message: `the save ${method} ${path} is sent`, timeout: 20_000 }).toBeGreaterThan(passFirst);
  for (const id of ids) await expectJobEvents(page, id, started);
  await whileHeld?.();
  release();
  for (const id of ids) await expectJobEvents(page, id, [...started, 'user_job_done']);
}
