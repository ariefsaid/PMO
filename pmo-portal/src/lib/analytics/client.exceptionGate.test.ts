// @vitest-environment jsdom
//
// SECURITY REGRESSION (2026-12-02, REV-errors finding 2.2a): the SDK's own exception autocapture
// (ExceptionObserver → wrapOnError / wrapUnhandledRejection) is a SECOND, `service`-less $exception
// producer. Left undefined, `capture_exceptions` defers to the project-level `autocaptureExceptions`
// remote toggle — so one PostHog settings flip would double-send every unhandled error (one event
// with our `service` from the AnalyticsProvider facade, one without, bypassing the facade entirely),
// doubling issue counts and growing a null bucket in the [PMO] Errors by-service tile while
// FR-PHO-100 reads as if every browser $exception carries `service`.
//
// Like client.deadClickGate.test.ts, this file does NOT mock posthog-js: it inits the REAL SDK as a
// separate NAMED instance with our EXACT production options object (buildPosthogInitOptions), and
// asserts against the SDK's OWN computed gate (ExceptionObserver.isEnabled) — including flipping the
// remote toggle AT the running instance, which is the exact scenario the pin must survive.
import { describe, expect, it } from 'vitest';
import posthog from 'posthog-js';
import type { ExceptionObserver } from 'posthog-js/lib/src/extensions/exception-autocapture';
import { buildPosthogInitOptions } from './client';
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

/** Stub the network for the duration of a real `posthog.init()` call — the point is the SDK's
 * in-memory gating decision (made synchronously during init), not any request. */
function withStubbedNetwork<T>(run: () => T): T {
  const originalFetch = global.fetch;
  global.fetch = (async () => ({
    ok: true,
    status: 200,
    json: async () => ({}),
    text: async () => '',
  })) as unknown as typeof fetch;
  try {
    return run();
  } finally {
    global.fetch = originalFetch;
  }
}

describe('capture_exceptions gate — the REAL SDK, not a mock (FR-PHO-100/109 SECURITY)', () => {
  it('our production config pins the SDK exception autocapture OFF, and the project-level autocaptureExceptions toggle cannot resurrect it (browser $exception goes through our facade only)', () => {
    const instance = withStubbedNetwork(() =>
      posthog.init(config.posthogKey, buildPosthogInitOptions(config), 'exception-gate-probe-1'),
    );

    expect(instance).toBeDefined();
    expect(instance!.config.capture_exceptions).toBe(false);
    // The SDK's own computed gate — not our assumption about what the config value does.
    // The `posthog-js` default import types against `dist/`; the observer class is only importable
    // from `lib/src` — same class, compiled twice, so TS sees a nominal mismatch on a private field.
    // `unknown` first, per the compiler's own suggestion (TS2352), as in client.deadClickGate.test.ts.
    const observer = instance!.exceptionObserver as unknown as ExceptionObserver;
    expect(observer.isEnabled).toBe(false);

    // The exact scenario the pin exists for: the project turns autocaptureExceptions ON.
    // ExceptionObserver re-evaluates its config on the remote-config change; the explicit false
    // must keep it disabled (the toggle is consulted ONLY when capture_exceptions is undefined).
    observer.onRemoteConfig({ autocaptureExceptions: true } as Parameters<ExceptionObserver['onRemoteConfig']>[0]);
    expect(observer.isEnabled).toBe(false);
  });

  it('mutation control: WITHOUT the pin the same remote toggle DOES enable the second producer — so deleting capture_exceptions:false turns this file red', () => {
    const unpinned = withStubbedNetwork(() =>
      posthog.init(
        config.posthogKey,
        // The pre-fix shape: no capture_exceptions key at all (undefined defers to the toggle).
        { ...buildPosthogInitOptions(config), capture_exceptions: undefined },
        'exception-gate-probe-2',
      ),
    );
    expect(unpinned!.exceptionObserver).toBeDefined();
    const observer = unpinned!.exceptionObserver as unknown as ExceptionObserver;
    observer.onRemoteConfig({ autocaptureExceptions: true } as Parameters<ExceptionObserver['onRemoteConfig']>[0]);
    expect(observer.isEnabled).toBe(true);
  });
});
