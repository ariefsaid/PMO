// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AnalyticsConfig } from '@/src/lib/analytics/config';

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

import { EntityFormModal } from '@/src/components/templates/EntityFormModal';
import { TextField } from '@/src/components/blocks/fields';
import { useEntityForm } from '@/src/components/blocks/form/useEntityForm';
import { analyticsClient } from './client';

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

type SubmitOutcome = 'completed' | 'draft_saved';

function OutcomeForm({
  submitOutcome,
  formSurface = 'company-form',
  closeOnSuccess = false,
}: {
  submitOutcome?: SubmitOutcome;
  formSurface?: string;
  closeOnSuccess?: boolean;
}) {
  const [open, setOpen] = useState(true);
  const form = useEntityForm({
    initialValues: { name: '' },
    validate: (values: { name: string }) =>
      values.name.trim() ? {} : { name: 'Name is required.' },
    idPrefix: formSurface,
    module: 'companies',
  });

  if (!open) return null;

  return (
    <EntityFormModal
      open
      title="Company form"
      submitLabel={submitOutcome === 'draft_saved' ? 'Save draft' : 'Save'}
      formSurface={formSurface}
      module="companies"
      dirty={form.isDirty}
      onClose={() => setOpen(false)}
      onSubmit={(event) => {
        event.preventDefault();
        void form.handleSubmit(async () => {
          if (submitOutcome === undefined) return;
          if (closeOnSuccess && submitOutcome === 'completed') setOpen(false);
          return submitOutcome;
        });
      }}
    >
      <TextField
        label="Name"
        value={form.values.name}
        onChange={(value: string) => form.setValue('name', value)}
      />
    </EntityFormModal>
  );
}

beforeEach(async () => {
  Object.values(eventSink).forEach((fn) => fn.mockReset());
  localStorage.clear();
  analyticsClient.__resetForTests();
  analyticsClient.init(config);
  await analyticsClient.ready();
});

afterEach(async () => {
  cleanup();
  // Let the pending exit check of the form this test left open run before the next test starts.
  await new Promise((resolve) => setTimeout(resolve, 10));
  analyticsClient.__resetForTests();
});

/** Every capture except the `started` marker, which has its own tests below. */
const calls = () => eventSink.capture.mock.calls.filter(([, p]) => (p as { outcome?: string }).outcome !== 'started');

describe('shared form outcome producers', () => {
  it('reports validation then a corrected, explicitly successful recovery without field values', async () => {
    render(<OutcomeForm submitOutcome="completed" closeOnSuccess />);

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(calls()).toEqual([
      [
        'form_validation_failed',
        { form_id: 'company-form', field_count: 1, reason_code: 'validation', module: 'companies' },
      ],
    ]);

    await userEvent.type(screen.getByLabelText('Name'), 'company-content-sentinel');
    expect(calls()).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls()).toHaveLength(3), { timeout: 1_000 });
    expect(calls().slice(1)).toEqual([
      [
        'form_outcome',
        { form_surface: 'company-form', module: 'companies', outcome: 'recovered' },
      ],
      [
        'form_outcome',
        { form_surface: 'company-form', module: 'companies', outcome: 'completed' },
      ],
    ]);
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('company-content-sentinel');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps a saved draft and an explicit discard cancellation out of completed outcomes', async () => {
    render(<OutcomeForm submitOutcome="draft_saved" />);
    await userEvent.type(screen.getByLabelText('Name'), 'draft-content-sentinel');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => expect(calls()).toHaveLength(1), { timeout: 1_000 });
    expect(calls()).toEqual([
      [
        'form_outcome',
        { form_surface: 'company-form', module: 'companies', outcome: 'draft_saved' },
      ],
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: /Keep editing/i }));
    expect(calls()).toEqual([
      [
        'form_outcome',
        { form_surface: 'company-form', module: 'companies', outcome: 'draft_saved' },
      ],
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: /^Discard$/i }));

    expect(calls()).toEqual([
      [
        'form_outcome',
        { form_surface: 'company-form', module: 'companies', outcome: 'draft_saved' },
      ],
      [
        'form_outcome',
        { form_surface: 'company-form', module: 'companies', outcome: 'cancelled' },
      ],
    ]);
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('draft-content-sentinel');
    expect(eventSink.capture.mock.calls.some(([name, properties]) =>
      name === 'form_outcome' && (properties as { outcome?: string }).outcome === 'completed',
    )).toBe(false);
  });

  it('does not treat a resolved callback without an explicit saved result as completion', async () => {
    render(<OutcomeForm />);
    await userEvent.type(screen.getByLabelText('Name'), 'unconfirmed-content-sentinel');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(calls()).toEqual([]);
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('unconfirmed-content-sentinel');
  });

  it('does not infer success or cancellation from an unrecognized form identifier', async () => {
    render(<OutcomeForm submitOutcome="completed" formSurface="typed-query-sentinel" />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(eventSink.capture).not.toHaveBeenCalled();
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('typed-query-sentinel');
  });

  it('keeps validation, completion and cancellation suppressed after opt-out', async () => {
    analyticsClient.optOut();
    render(<OutcomeForm submitOutcome="completed" />);
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(eventSink.capture).not.toHaveBeenCalled();
  });
});

describe('form start and unexplained exit (#3584)', () => {
  const outcomes = () => eventSink.capture.mock.calls
    .filter(([name]) => name === 'form_outcome')
    .map(([, p]) => (p as { outcome: string }).outcome);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 10));

  it('reports one start, then one unexplained exit when the dialog goes away with no outcome', async () => {
    const { unmount } = render(<OutcomeForm submitOutcome="completed" />);
    expect(outcomes()).toEqual(['started']);
    unmount();
    await settle();
    expect(outcomes()).toEqual(['started', 'unexplained_exit']);
    expect(eventSink.capture.mock.calls[1]).toEqual([
      'form_outcome',
      { form_surface: 'company-form', module: 'companies', outcome: 'unexplained_exit' },
    ]);
  });

  it('reports no unexplained exit after completion, even when the save closes the dialog', async () => {
    render(<OutcomeForm submitOutcome="completed" closeOnSuccess />);
    await userEvent.type(screen.getByLabelText('Name'), 'exit-content-sentinel');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await settle();
    expect(outcomes()).toEqual(['started', 'completed']);
    expect(JSON.stringify(eventSink.capture.mock.calls)).not.toContain('exit-content-sentinel');
  });

  it('reports no unexplained exit after an explicit cancellation', async () => {
    const { unmount } = render(<OutcomeForm submitOutcome="completed" />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    unmount();
    await settle();
    expect(outcomes()).toEqual(['started', 'cancelled']);
  });

  it('sends nothing for either marker after opt-out', async () => {
    analyticsClient.optOut();
    const { unmount } = render(<OutcomeForm submitOutcome="completed" />);
    unmount();
    await settle();
    expect(eventSink.capture).not.toHaveBeenCalled();
  });
});
