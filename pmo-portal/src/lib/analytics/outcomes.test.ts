// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsConfig } from './config';

const eventSink = vi.hoisted(() => ({
  init: vi.fn(),
  capture: vi.fn(),
  identify: vi.fn(),
  register: vi.fn(),
  reset: vi.fn(),
  captureException: vi.fn(),
  opt_out_capturing: vi.fn(),
  opt_in_capturing: vi.fn(),
}));

vi.mock('posthog-js', () => ({ default: eventSink }));

import { analyticsClient } from './client';
import {
  FORM_OUTCOMES,
  trackFormOutcome,
  trackSearchUsed,
  trackSearchOutcome,
  trackSearchResultSelected,
  trackSearchRetried,
  trackFormValidationFailed,
} from './index';

const config: AnalyticsConfig = {
  enabled: true,
  demoMode: false,
  replayAndAutocapture: false,
  posthogKey: 'ph_test',
  posthogHost: 'https://events.invalid',
  appEnv: 'test',
  isProd: false,
  demoAudience: 'internal',
  demoAccount: 'local',
};

beforeEach(() => {
  Object.values(eventSink).forEach((fn) => fn.mockReset());
  localStorage.clear();
  analyticsClient.__resetForTests();
});

afterEach(() => {
  analyticsClient.__resetForTests();
});

async function startAnalytics(): Promise<void> {
  analyticsClient.init(config);
  await analyticsClient.ready();
}

describe('search and form outcome analytics (fake PostHog sink)', () => {
  it('captures exact bounded outcomes, selections and each repeat attempt without record data', async () => {
    await startAnalytics();

    trackSearchUsed('companies-list', 0, 'companies');
    trackSearchUsed('companies-list', undefined, 'companies');
    trackSearchOutcome('companies-list', 'companies', { state: 'no_matches' });
    trackSearchOutcome('companies-list', 'companies', { state: 'unknown_count' });
    trackSearchOutcome('companies-list', 'companies', { state: 'failed' });
    trackSearchOutcome('companies-list', 'companies', { state: 'matches', resultCount: 2 });
    trackSearchResultSelected('companies-list', 'companies');
    trackSearchRetried('companies-list', 'companies');
    trackSearchRetried('companies-list', 'companies');

    for (const outcome of ['started', 'draft_saved', 'cancelled', 'recovered', 'completed', 'unexplained_exit'] as const) {
      trackFormOutcome('company-form', 'companies', outcome);
    }
    trackFormValidationFailed('company-form', 1, 'validation', 'companies');

    expect(eventSink.capture.mock.calls).toEqual([
      ['search_used', { search_surface: 'companies-list', result_count: 0, module: 'companies' }],
      ['search_used', { search_surface: 'companies-list', result_count: null, module: 'companies' }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'no_matches', result_count: 0 }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'unknown_count' }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'failed' }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'matches', result_count: 2 }],
      ['search_result_selected', { search_surface: 'companies-list', module: 'companies' }],
      ['search_retried', { search_surface: 'companies-list', module: 'companies' }],
      ['search_retried', { search_surface: 'companies-list', module: 'companies' }],
      ['form_outcome', { form_surface: 'company-form', module: 'companies', outcome: 'started' }],
      ['form_outcome', { form_surface: 'company-form', module: 'companies', outcome: 'draft_saved' }],
      ['form_outcome', { form_surface: 'company-form', module: 'companies', outcome: 'cancelled' }],
      ['form_outcome', { form_surface: 'company-form', module: 'companies', outcome: 'recovered' }],
      ['form_outcome', { form_surface: 'company-form', module: 'companies', outcome: 'completed' }],
      ['form_outcome', { form_surface: 'company-form', module: 'companies', outcome: 'unexplained_exit' }],
      ['form_validation_failed', { form_id: 'company-form', field_count: 1, reason_code: 'validation', module: 'companies' }],
    ]);

    const payload = JSON.stringify(eventSink.capture.mock.calls);
    expect(payload).not.toMatch(/typed-query-sentinel|record-content-sentinel|amount-sentinel|person-sentinel/);
    expect(eventSink.capture).toHaveBeenCalledTimes(16);
  });

  it('reports invalid counts as unknown and drops unrecognized identifiers', async () => {
    await startAnalytics();

    trackSearchOutcome('typed-query-sentinel', 'companies', { state: 'matches', resultCount: 0 });
    trackSearchOutcome('companies-list', 'companies', { state: 'matches', resultCount: 100_001 });
    trackFormOutcome('typed-query-sentinel', 'companies', 'completed');
    trackFormOutcome('company-form', 'companies', 'unbounded-state' as never);

    expect(eventSink.capture.mock.calls).toEqual([
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'unknown_count' }],
    ]);
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('typed-query-sentinel');
    expect(FORM_OUTCOMES).toEqual(['started', 'draft_saved', 'cancelled', 'recovered', 'completed', 'unexplained_exit']);
  });

  it('drops unrecognized values from every identifier slot', async () => {
    await startAnalytics();

    const unrecognized = [
      'typed-query-sentinel', 'person-sentinel', 'record-content-sentinel', 'amount-sentinel',
    ];
    for (const value of unrecognized) {
      trackSearchUsed(value, 1, 'companies');
      trackSearchUsed('companies-list', 1, value);
      trackSearchOutcome(value, 'companies', { state: 'failed' });
      trackSearchOutcome('companies-list', value, { state: 'failed' });
      trackSearchResultSelected(value, 'companies');
      trackSearchResultSelected('companies-list', value);
      trackSearchRetried(value, 'companies');
      trackSearchRetried('companies-list', value);
      trackFormOutcome(value, 'companies', 'completed');
      trackFormOutcome('company-form', value, 'completed');
      trackFormValidationFailed(value, 1, 'validation', 'companies');
      trackFormValidationFailed('company-form', 1, 'validation', value);
    }
    trackFormValidationFailed('company-form', 1, 'record-content-sentinel', 'companies');
    trackFormValidationFailed('company-form', 1_001, 'validation', 'companies');

    expect(eventSink.capture).not.toHaveBeenCalled();
    for (const value of unrecognized) expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain(value);
  });

  it('honours opt-out for every new event after an active positive control', async () => {
    await startAnalytics();
    trackSearchOutcome('companies-list', 'companies', { state: 'no_matches' });
    expect(eventSink.capture).toHaveBeenCalledTimes(1);

    eventSink.capture.mockClear();
    analyticsClient.optOut();
    trackSearchOutcome('companies-list', 'companies', { state: 'failed' });
    trackSearchUsed('companies-list', 1, 'companies');
    trackSearchResultSelected('companies-list', 'companies');
    trackSearchRetried('companies-list', 'companies');
    trackFormOutcome('company-form', 'companies', 'completed');

    expect(eventSink.capture).not.toHaveBeenCalled();
  });
});
