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
  trackSearchOutcome,
  trackSearchResultSelected,
  trackSearchRetried,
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

    trackSearchOutcome('companies-list', 'companies', { state: 'no_matches' });
    trackSearchOutcome('companies-list', 'companies', { state: 'unknown_count' });
    trackSearchOutcome('companies-list', 'companies', { state: 'failed' });
    trackSearchOutcome('companies-list', 'companies', { state: 'matches', resultCount: 2 });
    trackSearchResultSelected('companies-list', 'companies');
    trackSearchRetried('companies-list', 'companies');
    trackSearchRetried('companies-list', 'companies');

    for (const outcome of ['draft_saved', 'cancelled', 'recovered', 'completed', 'unexplained_exit'] as const) {
      trackFormOutcome('company-editor', 'companies', outcome);
    }

    expect(eventSink.capture.mock.calls).toEqual([
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'no_matches', result_count: 0 }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'unknown_count' }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'failed' }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'matches', result_count: 2 }],
      ['search_result_selected', { search_surface: 'companies-list', module: 'companies' }],
      ['search_retried', { search_surface: 'companies-list', module: 'companies' }],
      ['search_retried', { search_surface: 'companies-list', module: 'companies' }],
      ['form_outcome', { form_surface: 'company-editor', module: 'companies', outcome: 'draft_saved' }],
      ['form_outcome', { form_surface: 'company-editor', module: 'companies', outcome: 'cancelled' }],
      ['form_outcome', { form_surface: 'company-editor', module: 'companies', outcome: 'recovered' }],
      ['form_outcome', { form_surface: 'company-editor', module: 'companies', outcome: 'completed' }],
      ['form_outcome', { form_surface: 'company-editor', module: 'companies', outcome: 'unexplained_exit' }],
    ]);

    const payload = JSON.stringify(eventSink.capture.mock.calls);
    expect(payload).not.toMatch(/typed-query-sentinel|record-content-sentinel|amount-sentinel|person-sentinel/);
    expect(eventSink.capture).toHaveBeenCalledTimes(12);
  });

  it('reports invalid counts as unknown and collapses unsafe identifiers', async () => {
    await startAnalytics();

    trackSearchOutcome('Company Acme', 'companies', { state: 'matches', resultCount: 0 });
    trackSearchOutcome('companies-list', 'companies', { state: 'matches', resultCount: 100_001 });
    trackFormOutcome('person-sentinel with details', 'companies', 'completed');
    trackFormOutcome('company-editor', 'companies', 'unbounded-state' as never);

    expect(eventSink.capture.mock.calls).toEqual([
      ['search_outcome', { search_surface: 'unknown', module: 'companies', result_state: 'unknown_count' }],
      ['search_outcome', { search_surface: 'companies-list', module: 'companies', result_state: 'unknown_count' }],
      ['form_outcome', { form_surface: 'unknown', module: 'companies', outcome: 'completed' }],
    ]);
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('person-sentinel');
    expect(FORM_OUTCOMES).toEqual(['draft_saved', 'cancelled', 'recovered', 'completed', 'unexplained_exit']);
  });

  it('honours opt-out for every new event after an active positive control', async () => {
    await startAnalytics();
    trackSearchOutcome('companies-list', 'companies', { state: 'no_matches' });
    expect(eventSink.capture).toHaveBeenCalledTimes(1);

    eventSink.capture.mockClear();
    analyticsClient.optOut();
    trackSearchOutcome('companies-list', 'companies', { state: 'failed' });
    trackSearchResultSelected('companies-list', 'companies');
    trackSearchRetried('companies-list', 'companies');
    trackFormOutcome('company-editor', 'companies', 'completed');

    expect(eventSink.capture).not.toHaveBeenCalled();
  });
});
