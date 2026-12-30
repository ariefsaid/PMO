/**
 * AC-W2-8-01: the timesheet approve/reject action routes errors through
 * classifyMutationError (no raw err.message in the toast headline).
 * Covers both the approve path and the reject (Return) path.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';

// A Postgres-coded error that classifyMutationError maps to a specific headline.
const pgPermissionError = Object.assign(new Error('permission denied for table timesheets'), {
  code: '42501',
});

const { queue, approveMutate, rejectMutate } = vi.hoisted(() => ({
  queue: {
    data: [
      {
        id: 's1',
        status: 'Submitted',
        week_start_date: '2026-06-01',
        owner: { full_name: 'Dana Report' },
        entries: [{ project_id: 'p', entry_date: '2026-06-01', hours: 8 }],
      },
    ] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  // approve/reject promises reject with a coded error
  approveMutate: vi.fn(),
  rejectMutate: vi.fn(),
}));

vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetMutations: () => ({
    approve: {
      mutateAsync: approveMutate,
      isPending: false,
    },
    reject: { mutateAsync: rejectMutate, isPending: false },
  }),
}));

import { TimesheetApprovalPreview } from '../ApprovalsQueue';

const Preview = () => <TimesheetApprovalPreview sheet={queue.data[0] as never} surface="inline" onRetryEvidence={() => undefined} />;

beforeEach(() => {
  vi.clearAllMocks();
  approveMutate.mockRejectedValue(pgPermissionError);
  rejectMutate.mockRejectedValue(pgPermissionError);
});

describe('timesheet decision error classification (W2-8)', () => {
  it("AC-W2-8-01: approve onError routes through classifyMutationError (headline is the classified string, not raw err.message)", async () => {
    const user = userEvent.setup();
    render(
      <ImpersonationProvider realRole="Project Manager">
        <ToastProvider>
          <MemoryRouter><Preview /></MemoryRouter>
        </ToastProvider>
      </ImpersonationProvider>,
    );

    // Click Approve on the week
    const approveBtns = screen.getAllByRole('button', { name: /Approve/i });
    // The first one is the approve button on the week (before the dialog opens)
    await user.click(approveBtns[0]);

    // The confirm dialog opens — confirm it (dialog has another Approve button)
    await waitFor(() => {
      expect(screen.getByText(/Approve Dana Report's week/i)).toBeInTheDocument();
    });
    const allBtns = screen.getAllByRole('button', { name: /Approve/i });
    // Click the last Approve (the ConfirmDialog's confirm button)
    await user.click(allBtns[allBtns.length - 1]);

    // The toast headline must be the classified one (not the raw error message)
    // classifyMutationError('42501') → "You don't have permission to do that."
    expect(await findToastAnnouncement('alert', /you don't have permission to do that/i)).toBeInTheDocument();
    const openDialog = await screen.findByRole('dialog');
    expect(within(openDialog).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");

    // The raw error message must NOT be the toast headline
    expect(screen.queryByRole('heading', { name: /permission denied for table timesheets/i })).not.toBeInTheDocument();
  });

  it("AC-W2-8-01: reject (Return) onError routes through classifyMutationError (headline is the classified string, not raw err.message)", async () => {
    const user = userEvent.setup();
    render(
      <ImpersonationProvider realRole="Project Manager">
        <ToastProvider>
          <MemoryRouter><Preview /></MemoryRouter>
        </ToastProvider>
      </ImpersonationProvider>,
    );

    // Click "Return" on the week
    const returnBtn = screen.getByRole('button', { name: /return/i });
    await user.click(returnBtn);

    // The return dialog opens: a reason is required before it will send
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Reason for returning/), 'Needs correcting');
    await user.click(within(dialog).getByRole('button', { name: 'Return' }));

    // The toast headline must be the classified one (not the raw error message)
    expect(await findToastAnnouncement('alert', /you don't have permission to do that/i)).toBeInTheDocument();
    const openDialog = await screen.findByRole('dialog');
    expect(within(openDialog).getByRole('alert')).toHaveTextContent("You don't have permission to do that.");
    expect(within(openDialog).getByLabelText(/Reason for returning/)).toHaveValue('Needs correcting');

    // The raw error message must NOT be in the toast
    expect(screen.queryByRole('heading', { name: /permission denied for table timesheets/i })).not.toBeInTheDocument();
  });
});
