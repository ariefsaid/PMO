import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ may: true, mayReopen: true, transition: vi.fn(), cancel: vi.fn(), reopen: vi.fn(), checks: [] as { name: string; status: string }[], checksRead: 'ready' as 'ready' | 'pending' | 'error' }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, _entity: string, ctx?: { record?: { status?: string; closing_acceptance_id?: string | null } }) =>
    action === 'reopen'
      ? h.mayReopen && ctx?.record?.status === 'Closed' && !ctx?.record?.closing_acceptance_id
      : h.may,
}));
vi.mock('@/src/hooks/useWorkOrderChecks', () => ({ useWorkOrderChecks: () => ({
  data: h.checksRead === 'ready' ? h.checks : undefined, isPending: h.checksRead === 'pending', isError: h.checksRead === 'error', refetch: vi.fn(),
}) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useWorkOrderMutations: () => ({
    transition: { mutate: h.transition, isPending: false },
    cancel: { mutate: h.cancel, isPending: false },
    reopen: { mutate: h.reopen, isPending: false },
  }),
}));

import { useWorkOrderDecision } from './WorkOrderDecision';

type Row = Parameters<typeof useWorkOrderDecision>[0];
const Harness: React.FC<{ row: Row }> = ({ row }) => {
  const d = useWorkOrderDecision(row);
  return <>{d.primaryAction}{d.menuItems.map((m) => <button key={m.key} onClick={m.onSelect}>{m.label}</button>)}{d.dialogs}</>;
};
const draft = { id: 'wo-1', project_id: 'p-1', status: 'Draft' as const, title: 'Site works', issue_eligibility: 'allowed' };
const renderWith = (row: Row) => render(<ToastProvider><Harness row={row} /></ToastProvider>);

describe('AC-WOC-002 issue or cancel a work order on its own page', () => {
  beforeEach(() => { h.may = true; h.mayReopen = true; h.checks = []; h.checksRead = 'ready'; h.transition.mockClear(); h.cancel.mockClear(); h.reopen.mockClear(); });

  it('issues a Draft the reader may issue, after a confirm', async () => {
    renderWith(draft);
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    expect(h.transition).toHaveBeenCalledWith({ id: 'wo-1', to: 'Issued' }, expect.anything());
  });

  it('AC-WOC-003 names the checks still open in the Issue confirm, and still lets it issue', async () => {
    h.checks = [{ name: 'Drawings checked', status: 'Done' }, { name: 'Permit checked', status: 'To Do' }];
    renderWith(draft);
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    expect(screen.getByTestId('wo-issue-open-checks')).toHaveTextContent('Still open: Permit checked');
    expect(screen.getByRole('button', { name: 'Issue work order' })).toBeEnabled();
  });

  it('#3847 shows a loading line and keeps Issue disabled until the checks have loaded', async () => {
    h.checksRead = 'pending';
    const view = renderWith(draft);
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    expect(screen.getByText('Loading the checks…')).toBeInTheDocument();
    const confirm = screen.getByRole('button', { name: 'Issue work order' });
    expect(confirm).toBeDisabled();
    await userEvent.click(confirm);
    expect(h.transition).not.toHaveBeenCalled();
    h.checksRead = 'ready';
    h.checks = [{ name: 'Permit checked', status: 'To Do' }];
    view.rerender(<ToastProvider><Harness row={{ ...draft }} /></ToastProvider>);
    expect(screen.queryByText('Loading the checks…')).toBeNull();
    expect(screen.getByTestId('wo-issue-open-checks')).toHaveTextContent('Still open: Permit checked');
    expect(screen.getByRole('button', { name: 'Issue work order' })).toBeEnabled();
  });

  it('#3847 a failed read of the checks shows Retry and does not start blocking Issue', async () => {
    h.checksRead = 'error';
    renderWith(draft);
    await userEvent.click(screen.getByRole('button', { name: 'Issue work order' }));
    expect(screen.getByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Issue work order' })).toBeEnabled();
  });

  it('offers no Issue while the value still needs someone else, nor to a role that cannot move work orders', () => {
    const { unmount } = renderWith({ ...draft, issue_eligibility: 'self' });
    expect(screen.queryByRole('button', { name: 'Issue work order' })).toBeNull();
    unmount();
    h.may = false;
    renderWith(draft);
    expect(screen.queryByRole('button', { name: 'Issue work order' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel work order' })).toBeNull();
  });

  it('cancels with the reason typed', async () => {
    renderWith(draft);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel work order' }));
    await userEvent.type(screen.getByLabelText(/Reason for cancelling/), 'Client withdrew the order');
    const confirms = screen.getAllByRole('button', { name: 'Cancel work order' });
    await userEvent.click(confirms[confirms.length - 1]);
    expect(h.cancel).toHaveBeenCalledWith({ id: 'wo-1', reason: 'Client withdrew the order' }, expect.anything());
  });

  it('an issued work order has no further lifecycle transition to promote as a primary action', () => {
    renderWith({ ...draft, status: 'Issued' });
    expect(screen.queryByRole('button', { name: 'Issue work order' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Cancel work order' })).toBeInTheDocument();
  });
  it('offers nothing on a cancelled work order', () => {
    renderWith({ ...draft, status: 'Cancelled', issue_eligibility: 'unavailable' });
    expect(screen.queryByRole('button', { name: 'Issue work order' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel work order' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Reopen work order' })).toBeNull();
  });

  it('AC-WOR-001 Admin reopens a Closed work order without a confirmed final acceptance with a reason', async () => {
    renderWith({ ...draft, status: 'Closed', closing_acceptance_id: null });
    await userEvent.click(screen.getByRole('button', { name: 'Reopen work order' }));
    await userEvent.type(screen.getByLabelText(/Reason for reopening/), 'Closed prematurely before late material');
    const confirms = screen.getAllByRole('button', { name: 'Reopen work order' });
    await userEvent.click(confirms[confirms.length - 1]);
    expect(h.reopen).toHaveBeenCalledWith({ id: 'wo-1', reason: 'Closed prematurely before late material' }, expect.anything());
  });

  it('AC-WOR-001 hides Reopen when closed by final acceptance or when caller lacks reopen permission', () => {
    const { unmount } = renderWith({ ...draft, status: 'Closed', closing_acceptance_id: 'bast-1' });
    expect(screen.queryByRole('button', { name: 'Reopen work order' })).toBeNull();
    unmount();
    h.mayReopen = false;
    renderWith({ ...draft, status: 'Closed', closing_acceptance_id: null });
    expect(screen.queryByRole('button', { name: 'Reopen work order' })).toBeNull();
  });
});
