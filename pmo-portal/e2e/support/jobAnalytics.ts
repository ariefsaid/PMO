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
