// @vitest-environment jsdom
//
// #2628: from the opt-out on, the open page starts no request to the analytics host, also none for the
// library's settings or extra scripts; opting in again restores the normal state. This runs the REAL
// posthog-js: a mock cannot say what the library still asks for on its own. jsdom never loads a script,
// so each test plays the network's part and settles the library's script tags by hand.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsConfig } from './config';

const HOST = 'https://ph-e2e.invalid';
const KEY = 'phc_' + 'a'.repeat(24);
const config: AnalyticsConfig = {
  enabled: true, demoMode: false, replayAndAutocapture: false,
  posthogKey: KEY, posthogHost: HOST, appEnv: 'test',
  isProd: false, demoAudience: 'internal', demoAccount: 'local',
};
const SETTINGS = { hasFeatureFlags: true, surveys: false, supportedCompression: [] };

let fetched: string[] = [];
const settingsWindow = window as unknown as { _POSTHOG_REMOTE_CONFIG?: unknown; __PosthogExtensions__?: unknown };

/** Script tags that ask the analytics host for something. */
const requestedScripts = () =>
  [...document.querySelectorAll('script')].filter((s) => s.src.startsWith(HOST)).map((s) => new URL(s.src).pathname);
const settingsScript = () =>
  [...document.querySelectorAll('script')].find((s) => s.src.endsWith('/config.js')) as HTMLScriptElement;
const requests = () => [...requestedScripts(), ...fetched];

/** A fresh real instance per test: the library's default instance starts only once per process. */
async function start() {
  vi.resetModules();
  const { default: shared } = await vi.importActual<typeof import('posthog-js')>('posthog-js');
  const posthog = new (shared.constructor as new () => typeof shared)();
  vi.doMock('posthog-js', () => ({ default: posthog }));
  const { analyticsClient } = await import('./client');
  analyticsClient.init(config);
  await analyticsClient.ready();
  return { analyticsClient, posthog };
}

// The library keeps the `fetch` it finds when it loads, so one stub is in place before the first import.
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    fetched.push(new URL(url).pathname);
    const body = JSON.stringify(url.includes('/config') ? SETTINGS : {});
    return { ok: true, status: 200, text: async () => body };
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  window.localStorage.clear();
  document.body.innerHTML = '';
  delete settingsWindow._POSTHOG_REMOTE_CONFIG;
  fetched = [];
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  vi.doUnmock('posthog-js');
});

describe('#2628 AC-CON-003: an opt-out in the open session stops every new request of the real library', () => {
  it('starts no settings request when the settings script fails after the opt-out, and asks for them after opting in', async () => {
    const { analyticsClient } = await start();
    expect(settingsScript(), 'the settings script must be on its way before the opt-out').toBeTruthy();
    const before = requests();

    analyticsClient.optOut();
    settingsScript().onerror?.(new Event('error'));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(requests()).toEqual(before);

    analyticsClient.optIn();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetched).toContain(`/array/${KEY}/config`);
    expect(fetched).toContain('/flags/');
  });

  it('starts no extra script and no flags request when the settings arrive after the opt-out, and both after opting in', async () => {
    const { analyticsClient, posthog } = await start();
    const before = requests();

    analyticsClient.optOut();
    settingsWindow._POSTHOG_REMOTE_CONFIG = { [KEY]: { config: SETTINGS } };
    settingsScript().onload?.(new Event('load'));
    const loadExtra = (settingsWindow.__PosthogExtensions__ as {
      loadExternalDependency: (ph: unknown, kind: string, done: (err?: unknown) => void) => void;
    }).loadExternalDependency;
    const done = vi.fn();
    loadExtra(posthog, 'logs', done);
    await vi.advanceTimersByTimeAsync(6 * 60_000);
    expect(requests()).toEqual(before);
    expect(done, 'a held script waits; it is not reported as failed').not.toHaveBeenCalled();

    analyticsClient.optIn();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(fetched).toContain('/flags/');
    expect(requestedScripts()).toContain('/static/logs.js');
    const extra = [...document.querySelectorAll('script')].find((s) => s.src.includes('/static/logs.js'))!;
    extra.onload?.(new Event('load'));
    expect(done).toHaveBeenCalledTimes(1);
  });

  it('drops events that wait in the library at the opt-out, and sends new events after opting in', async () => {
    const { analyticsClient } = await start();
    analyticsClient.capture('app_route_viewed', {});
    const before = requests();

    analyticsClient.optOut();
    await vi.advanceTimersByTimeAsync(60_000);
    window.dispatchEvent(new Event('pagehide'));
    expect(requests()).toEqual(before);

    analyticsClient.optIn();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetched.filter((path) => path === '/e/' || path.startsWith('/i/')), 'the dropped event must stay dropped').toEqual([]);
    analyticsClient.capture('app_route_viewed', {});
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetched.filter((path) => path === '/e/' || path.startsWith('/i/'))).toHaveLength(1);
  });

  it('the installed library still has the private request method that the hold wraps', async () => {
    const { default: posthog } = await vi.importActual<typeof import('posthog-js')>('posthog-js');
    // An upgrade that renames or removes it fails here: find the new single point of sending first.
    expect(typeof (Object.getPrototypeOf(posthog) as { _send_request?: unknown })._send_request).toBe('function');
  });
});
