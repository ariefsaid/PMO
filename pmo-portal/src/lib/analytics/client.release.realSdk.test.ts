// @vitest-environment jsdom
//
// Release attribution (owner ask, 1 Dec 2026): "we could not tell … even the release on a third of
// events (release = null)". The build stamp is registered as a PostHog super property once at
// `init()` — and `posthog.reset()` (the logout path, `AnalyticsProvider`) CLEARS super properties.
// The provider re-registers its own context afterwards but not the stamp, so every event after a
// logout in the same page load reported `release: null`.
//
// Proven against the REAL SDK, like client.currentUrlLeak.realSdk.test.ts: a mocked SDK would
// happily keep a property the real one drops on reset(), which is precisely the bug.
import { beforeEach, describe, it, expect, vi } from 'vitest';
import posthog from 'posthog-js';
import { analyticsClient } from './client';
import type { AnalyticsConfig } from './config';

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

async function withStubbedNetwork<T>(run: () => Promise<T>): Promise<T> {
  const originalFetch = global.fetch;
  global.fetch = (async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => '',
  })) as unknown as typeof fetch;
  try {
    return await run();
  } finally {
    global.fetch = originalFetch;
  }
}

const releaseOf = (event: ReturnType<typeof posthog.capture>) =>
  (event?.properties as Record<string, unknown>)?.release;

beforeEach(() => {
  if (posthog.__loaded) {
    posthog.opt_in_capturing();
    posthog.reset();
  }
  window.localStorage.clear();
  analyticsClient.__resetForTests();
});

describe('release stamp on every event — the REAL SDK captured payload', () => {
  it('AC-PHO-012: an ordinary captured event carries the build stamp', async () => {
    const event = await withStubbedNetwork(async () => {
      analyticsClient.init(config);
      await analyticsClient.ready();
      return posthog.capture('route_first_data', { route: '/projects/:projectId' });
    });
    expect(releaseOf(event)).toBe(__GIT_SHA__);
  });

  it('the stamp survives logout (posthog.reset() clears super properties) — the production null-release cause', async () => {
    const event = await withStubbedNetwork(async () => {
      analyticsClient.init(config);
      await analyticsClient.ready();
      analyticsClient.reset(); // logout: AnalyticsProvider's identity sync
      return posthog.capture('route_first_data', { route: '/login' });
    });
    expect(releaseOf(event)).toBe(__GIT_SHA__);
  });

  it('the stamp is still there after logout + the provider re-registering its context', async () => {
    const event = await withStubbedNetwork(async () => {
      analyticsClient.init(config);
      await analyticsClient.ready();
      analyticsClient.reset();
      analyticsClient.register({ environment: 'test' }); // exactly what AnalyticsProvider does next
      return posthog.capture('app_route_viewed', { route: '/login' });
    });
    expect(releaseOf(event)).toBe(__GIT_SHA__);
  });

  it('an exception captured after logout is attributable to its release too', async () => {
    const seen: unknown[] = [];
    const off = posthog.on('eventCaptured', (e: { event?: string; properties?: Record<string, unknown> }) => {
      if (e.event === '$exception') seen.push(e.properties?.release);
    });
    try {
      await withStubbedNetwork(async () => {
        analyticsClient.init(config);
        await analyticsClient.ready();
        analyticsClient.reset();
        analyticsClient.captureException({ name: 'TypeError', message: 'boom' });
      });
    } finally {
      off();
    }
    expect(seen).toContain(__GIT_SHA__);
  });

  it('identify -> reset -> capture rotates distinct_id, drops prior person/org super properties, and keeps release', async () => {
    const { beforeId, event } = await withStubbedNetwork(async () => {
      analyticsClient.init(config);
      await analyticsClient.ready();
      analyticsClient.identify({ userId: 'user-abc-123', role: 'admin', orgId: 'org-xyz-999' });
      const beforeId = posthog.get_distinct_id();
      analyticsClient.reset();
      const event = posthog.capture('route_first_data', { route: '/login' });
      return { beforeId, event };
    });
    const props = (event?.properties ?? {}) as Record<string, unknown>;
    expect(beforeId).toBe('user-abc-123');
    expect(props.distinct_id).not.toBe('user-abc-123');
    expect(props.role).toBeUndefined();
    expect(props.org_id).toBeUndefined();
    expect(props.release).toBe(__GIT_SHA__);
  });

  it('reset() for an opted-out user re-asserts opt-out first and does not write release to persistence', async () => {
    await withStubbedNetwork(async () => {
      analyticsClient.init(config);
      await analyticsClient.ready();
      analyticsClient.optOut();
      expect(posthog.has_opted_out_capturing()).toBe(true);

      const registerSpy = vi.spyOn(posthog, 'register');
      const optOutSpy = vi.spyOn(posthog, 'opt_out_capturing');
      try {
        analyticsClient.reset();
        expect(optOutSpy).toHaveBeenCalledTimes(1);
        expect(registerSpy).not.toHaveBeenCalledWith(expect.objectContaining({ release: expect.anything() }));
        expect(posthog.has_opted_out_capturing()).toBe(true);
        expect(posthog.get_property('release')).toBeUndefined();
      } finally {
        registerSpy.mockRestore();
        optOutSpy.mockRestore();
      }
    });
  });
});
