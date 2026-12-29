/**
 * AC-JR-W1-09 — the timesheet preview's read-only hours grid renders the project name as a
 * /projects/:id link (T09 wiring).
 *
 * S-1: Close the traceability gap — this AC had no owning test (spec-reviewer minor).
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const { queue } = vi.hoisted(() => ({
  queue: {
    data: [
      {
        id: 's1',
        status: 'Submitted',
        week_start_date: '2026-06-02', // Monday
        owner: { full_name: 'Anita Rao' },
        entries: [
          {
            project_id: 'proj-apollo',
            entry_date: '2026-06-02',
            hours: 8,
            project: { name: 'Apollo Station', code: 'PRJ-014' },
          },
        ],
      },
    ] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetMutations: () => ({
    approve: { mutate: vi.fn(), isPending: false },
    reject: { mutate: vi.fn(), isPending: false },
  }),
}));

import { TimesheetApprovalPreview } from '../ApprovalsQueue';

const Preview = () => <TimesheetApprovalPreview sheet={queue.data[0] as never} surface="inline" onRetryEvidence={() => undefined} />;

const renderPM = () =>
  render(
    <MemoryRouter>
      <ImpersonationProvider realRole="Project Manager">
        <ToastProvider>
          <Preview />
        </ToastProvider>
      </ImpersonationProvider>
    </MemoryRouter>,
  );

describe('AC-JR-W1-09: the timesheet preview links each project in its hours grid', () => {
  it('AC-JR-W1-09: the read-only grid shows one /projects/:id link for the project', () => {
    renderPM();
    expect(screen.getByRole('link', { name: /Open Apollo Station/i })).toHaveAttribute('href', '/projects/proj-apollo');
  });
});

describe('AC-002 #1325: the preview shows the short name', () => {
  it('links the short name with the contractual title as description', () => {
    (queue.data[0].entries as Array<Record<string, unknown>>)[0].project = { name: 'Apollo Station', short_name: 'Apollo', code: 'PRJ-014' };
    renderPM();
    const link = screen.getByRole('link', { name: 'Open Apollo' });
    expect(link).toHaveAccessibleDescription('Apollo Station');
    expect(link).toHaveAttribute('title', 'Apollo Station');
  });
});
