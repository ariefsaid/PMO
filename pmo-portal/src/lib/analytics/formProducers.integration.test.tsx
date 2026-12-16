// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { AnalyticsConfig } from './config';

const sink = vi.hoisted(() => ({
  init: vi.fn(), capture: vi.fn(), identify: vi.fn(), register: vi.fn(), reset: vi.fn(),
  captureException: vi.fn(), opt_out_capturing: vi.fn(), opt_in_capturing: vi.fn(),
}));
const repo = vi.hoisted(() => ({ requestMissingMaterial: vi.fn() }));
vi.mock('posthog-js', () => ({ default: sink }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: repo } } }));

import { analyticsClient } from './client';
import { trackFormOutcome, trackFormRetried } from './index';
import { MissingMaterialRequest } from '@/src/components/stock/MissingMaterialRequest';

const config: AnalyticsConfig = {
  enabled: true, demoMode: false, replayAndAutocapture: false, posthogKey: 'ph_test',
  posthogHost: 'https://events.invalid', appEnv: 'test', isProd: false, demoAudience: 'internal', demoAccount: 'local',
};
const events = (name: string) => sink.capture.mock.calls.filter((c) => c[0] === name).map((c) => c[1]);

beforeEach(async () => {
  Object.values(sink).forEach((fn) => fn.mockReset());
  repo.requestMissingMaterial.mockReset();
  localStorage.clear();
  analyticsClient.__resetForTests();
  analyticsClient.init(config);
  await analyticsClient.ready();
  sink.capture.mockClear();
});
afterEach(() => analyticsClient.__resetForTests());

describe('form outcome producers (fake sink)', () => {
  it('missing-material request: a failure sends nothing, the explicit retry sends one retry, only the confirmed send completes', async () => {
    const user = userEvent.setup();
    repo.requestMissingMaterial.mockRejectedValueOnce(new Error('lost reply')).mockResolvedValueOnce(2);
    render(<MissingMaterialRequest name="Zq-secret-bolt" />);
    await user.click(screen.getByRole('button'));
    await screen.findByTestId('material-request-error');
    // The failure is the central save_failed signal only: no completion, no retry yet.
    expect(events('form_outcome')).toEqual([]);
    expect(events('form_retried')).toEqual([]);

    await user.click(screen.getByRole('button'));
    await screen.findByTestId('material-request-sent');
    expect(events('form_retried')).toEqual([{ form_surface: 'missing-material-request', module: 'stock' }]);
    expect(events('form_outcome')).toEqual([{ form_surface: 'missing-material-request', module: 'stock', outcome: 'completed' }]);
    expect(JSON.stringify(sink.capture.mock.calls)).not.toMatch(/Zq-secret/);
  });

  it('only declared form surfaces and modules are accepted', async () => {
    trackFormOutcome('site-report-detail', 'site-reports', 'draft_saved');
    trackFormOutcome('new-site-report', 'site-reports', 'completed');
    trackFormRetried('material-request-form', 'material-requests');
    trackFormRetried('Zq-secret-name', 'site-reports');
    trackFormOutcome('site-report-detail', 'Zq-module', 'completed');
    await waitFor(() => expect(sink.capture).toHaveBeenCalledTimes(3));
    expect(events('form_retried')).toEqual([{ form_surface: 'material-request-form', module: 'material-requests' }]);
    expect(JSON.stringify(sink.capture.mock.calls)).not.toMatch(/Zq-/);
  });
});
