import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { findToastAnnouncement } from '@/src/components/ui/__tests__/toastTestQueries';
import type { Role } from '@/src/auth/AuthContext';

/**
 * AC-IXD-TS-W5-3 — evidence-based bulk approve (N12): the controller and the confirm dialog the
 * /approvals page uses. Bulk select only offers weeks where `timesheetActions(...).approve` is true,
 * fires the existing per-sheet approve RPC N times, resilient to partial failure, and aggregates the
 * result into ONE toast. The harness stands in for the page's own select column and bulk bar.
 */
const { mutateAsyncMock, settleBatchMock } = vi.hoisted(() => ({
  settleBatchMock: vi.fn(),
  mutateAsyncMock: vi.fn(),
}));

vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetMutations: () => ({
    approve: { mutateAsync: mutateAsyncMock, isPending: false },
    reject: { mutate: vi.fn(), isPending: false },
    settleBatch: settleBatchMock,
  }),
}));

import { TimesheetBulkConfirm, useTimesheetBulkApprove } from '../TimesheetBulkApprove';

type Sheets = Parameters<typeof useTimesheetBulkApprove>[0];
const week = (id: string, owner: string, entries: unknown = [{ project_id: 'pA', entry_date: '2026-06-01', hours: 8 }]) =>
  ({ id, status: 'Submitted', week_start_date: '2026-06-01', owner: { full_name: owner }, entries }) as unknown as Sheets[number];
const SHEETS: Sheets = [week('s1', 'Anita Rao'), week('s2', 'Dev Shah')];

const Bulk = ({ sheets }: { sheets: Sheets }) => {
  const bulk = useTimesheetBulkApprove(sheets);
  return (
    <>
      <button onClick={bulk.toggleSelectAll}>Tick all</button>
      <button onClick={bulk.exitSelection}>Untick all</button>
      <button onClick={() => bulk.setConfirmOpen(true)}>Approve ticked</button>
      {sheets.filter((sheet) => bulk.approvableIds.has(sheet.id)).map((sheet) => (
        <input key={sheet.id} type="checkbox" aria-label={sheet.owner?.full_name ?? ''} checked={bulk.effectiveSelected.has(sheet.id)} onChange={() => bulk.toggleSelected(sheet.id)} />
      ))}
      <output aria-label="Failed weeks">{bulk.failedIds.join(',')}</output>
      <TimesheetBulkConfirm controller={bulk} sheets={sheets} />
    </>
  );
};

const tree = (realRole: Role, sheets: Sheets) => (
  <ImpersonationProvider realRole={realRole}><ToastProvider><Bulk sheets={sheets} /></ToastProvider></ImpersonationProvider>
);
const renderAs = (realRole: Role, sheets = SHEETS) => render(tree(realRole, sheets));
const box = (name: string) => screen.getByRole('checkbox', { name });
const openConfirm = async () => {
  await userEvent.click(screen.getByRole('button', { name: 'Approve ticked' }));
  return screen.findByRole('dialog');
};
const approveAll = async (count = 2) => {
  await userEvent.click(screen.getByRole('button', { name: 'Tick all' }));
  await userEvent.click(within(await openConfirm()).getByRole('button', { name: `Approve ${count}` }));
};
const failFirst = () => mutateAsyncMock.mockImplementation((arg: { id: string }) =>
  arg.id === 's1' ? Promise.reject(new Error('separation of duties')) : Promise.resolve(undefined));

beforeEach(() => {
  mutateAsyncMock.mockReset().mockResolvedValue(undefined);
  settleBatchMock.mockReset();
});

describe('AC-IXD-TS-W5-3: N12 evidence-based bulk approve', () => {
  it('non-approver (Finance) can select nothing', () => {
    renderAs('Finance');
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('approving the ticked weeks fires the per-sheet approve once each, after the confirm', async () => {
    renderAs('Project Manager');
    await userEvent.click(box('Anita Rao'));
    await userEvent.click(box('Dev Shah'));
    const dialog = await openConfirm();
    expect(mutateAsyncMock).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve 2' }));
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(2));
    expect(mutateAsyncMock.mock.calls[0][0]).toEqual({ id: 's1', batch: true });
    expect(mutateAsyncMock.mock.calls[1][0]).toEqual({ id: 's2', batch: true });
  });

  it('AC-IXD-TS-W5-3-bulk-fix: approving two or more weeks closes the dialog and shows one aggregate toast (RQ v5 fix)', async () => {
    // React Query v5 drops per-call callbacks for all but the last in-flight `mutate`, which once left the dialog stuck.
    renderAs('Project Manager');
    await approveAll();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findToastAnnouncement('status', /timesheets approved/i)).toBeInTheDocument();
  });

  it('selects only weeks with loaded evidence', async () => {
    renderAs('Project Manager', [SHEETS[0], week('s2', 'Alex Missing', null)]);
    await userEvent.click(screen.getByRole('button', { name: 'Tick all' }));
    const dialog = await openConfirm();
    expect(within(dialog).getByText(/Anita Rao/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/Alex Missing/)).not.toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Approve 1' }));
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledWith({ id: 's1', batch: true }));
    expect(mutateAsyncMock).toHaveBeenCalledTimes(1);
  });

  it('drops the selection and the open confirm when the weeks go away, and does not bring them back', async () => {
    const view = renderAs('Project Manager');
    await userEvent.click(screen.getByRole('button', { name: 'Tick all' }));
    await openConfirm();
    view.rerender(tree('Project Manager', []));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.rerender(tree('Project Manager', SHEETS));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(box('Anita Rao')).not.toBeChecked();
    expect(mutateAsyncMock).not.toHaveBeenCalled();
  });

  it('resilient: a partial failure still approves the rest and reports one aggregate toast', async () => {
    failFirst();
    renderAs('Project Manager');
    await approveAll();
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(2));
    expect(await findToastAnnouncement('alert', /1 approved/i)).toBeInTheDocument();
    expect(await findToastAnnouncement('alert', /1 failed/i)).toBeInTheDocument();
  });

  it('coalesces refresh: one settleBatch after the whole batch, not one per sheet (partial success still refreshes)', async () => {
    failFirst();
    renderAs('Project Manager');
    await approveAll();
    await waitFor(() => expect(settleBatchMock).toHaveBeenCalledTimes(1));
    expect(settleBatchMock).toHaveBeenCalledWith(['s2']);
  });

  it('keeps the failed week selected and named so it can be retried without resubmitting successes', async () => {
    failFirst();
    renderAs('Project Manager');
    await approveAll();
    await waitFor(() => expect(screen.getByLabelText('Failed weeks')).toHaveTextContent(/^s1$/));
    expect(box('Anita Rao')).toBeChecked();
    expect(box('Dev Shah')).not.toBeChecked();
    mutateAsyncMock.mockReset().mockResolvedValue(undefined);
    await userEvent.click(within(await openConfirm()).getByRole('button', { name: 'Approve 1' }));
    await waitFor(() => expect(mutateAsyncMock).toHaveBeenCalledTimes(1));
    expect(mutateAsyncMock).toHaveBeenCalledWith({ id: 's1', batch: true });
  });

  it('T18 M1: when every week fails, settleBatch still runs (with no ids) so stale rows refresh', async () => {
    mutateAsyncMock.mockRejectedValue(new Error('stale'));
    renderAs('Project Manager');
    await approveAll();
    await waitFor(() => expect(settleBatchMock).toHaveBeenCalledWith([]));
  });

  it('T18 M2: a throwing refresh still closes the dialog, clears running and shows the outcome toast', async () => {
    settleBatchMock.mockRejectedValue(new Error('refresh failed'));
    renderAs('Project Manager');
    await approveAll();
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await findToastAnnouncement('status', /timesheets approved/i)).toBeInTheDocument();
  });

  it('clearing the selection unticks every week', async () => {
    renderAs('Project Manager');
    await userEvent.click(screen.getByRole('button', { name: 'Tick all' }));
    expect(box('Anita Rao')).toBeChecked();
    await userEvent.click(screen.getByRole('button', { name: 'Untick all' }));
    expect(box('Anita Rao')).not.toBeChecked();
    expect(box('Dev Shah')).not.toBeChecked();
  });
});
