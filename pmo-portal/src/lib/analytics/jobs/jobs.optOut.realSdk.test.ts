// @vitest-environment jsdom
//
// E13-REQ-07: a job event honours the analytics opt-out against the REAL posthog-js SDK.
// An absence test needs a positive control, so the same call is first shown to reach the network.
import { beforeEach, describe, expect, it } from 'vitest';
import posthog from 'posthog-js';
import { analyticsClient } from '../client';
import { trackJobDone, trackJobStarted, __resetJobsForTests } from './index';
import type { AnalyticsConfig } from '../config';

const config: AnalyticsConfig = {
  enabled: true,
  demoMode: false,
  replayAndAutocapture: false,
  posthogKey: 'phc_' + 'a'.repeat(24),
  posthogHost: 'https://ph-e2e.invalid',
  appEnv: 'test',
  isProd: false,
  demoAudience: 'internal',
  demoAccount: 'local',
};

/** Runs `run` and returns the URLs the SDK tried to send to (`_send_request` is its single egress). */
async function sentUrls(run: () => void): Promise<string[]> {
  const urls: string[] = [];
  analyticsClient.init(config);
  await analyticsClient.ready();
  posthog.set_config({ request_batching: false });
  posthog._send_request = (options) => { urls.push(options.url); };
  run();
  await new Promise((resolve) => setTimeout(resolve, 50));
  return urls;
}

beforeEach(() => {
  window.localStorage.clear();
  analyticsClient.__resetForTests();
  __resetJobsForTests();
});

describe('E13-REQ-07 job events and the analytics opt-out (real SDK)', () => {
  it('control: an opted-in user sends the job events to the PostHog host', async () => {
    const urls = await sentUrls(() => { trackJobStarted('ENG-1'); trackJobDone('ENG-1'); });
    expect(urls.some((u) => u.startsWith('https://ph-e2e.invalid/'))).toBe(true);
  });

  it('an opted-out user sends nothing', async () => {
    analyticsClient.optOut();
    const urls = await sentUrls(() => { trackJobStarted('ENG-1'); trackJobDone('ENG-1'); });
    expect(urls).toEqual([]);
  });
});
