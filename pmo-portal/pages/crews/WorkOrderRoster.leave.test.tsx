import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ onLeave: [] as string[], q: {} as Record<string, unknown>, failDay: '2026-11-05', refetch: vi.fn() }));
vi.mock('@/src/hooks/useCrews', () => ({
  useWorkOrderRoster: () => ({
    data: [{
      crew_id: 'c1', crew_code: 'CR-1', crew_name: 'Crew one', field_controller_id: null,
      members: [{ worker_id: 'w1', display_name: 'Ana', standard_role_id: null }, { worker_id: 'w2', display_name: 'Budi', standard_role_id: null }],
      roles: [], shortfall: 0,
    }],
    isPending: false, isError: false, refetch: vi.fn(),
  }),
  useWorkOrderCrews: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useCrews: () => ({ data: [], isPending: false, isError: false }),
  useCrewWorkOrders: () => ({ data: [{ id: 'wo1', wo_number: 'WO-1', title: 'Pipe rack' }], isLoading: false, isError: false, refetch: vi.fn() }),
  useCrewMutations: () => ({ roster: { mutateAsync: vi.fn() }, endRoster: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/hooks/useLeave', () => ({ useLeaveOnDate: (d: string | null) => ({ data: h.onLeave, refetch: h.refetch, ...(d === h.failDay ? h.q : {}) }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager' as Role, effectiveRole: 'Project Manager' as Role }) }));

import { WorkOrderRoster } from './WorkOrderRoster';

const open = () => render(<MemoryRouter initialEntries={['/crews?view=roster&wo=wo1&date=2026-11-05']}><ToastProvider><WorkOrderRoster /></ToastProvider></MemoryRouter>);

describe('roster leave marker (#2708)', () => {
  beforeEach(() => { h.onLeave = []; h.q = {}; h.failDay = '2026-11-05'; h.refetch = vi.fn(); });
  it('AC-LV-014 a member on approved leave carries a marker; the others do not', () => {
    h.onLeave = ['w1'];
    open();
    const crew = screen.getByRole('region', { name: /Crew one/ });
    expect(within(crew).getAllByText('On leave')).toHaveLength(1);
    expect(within(within(crew).getByText('Ana').closest('tr')!).getByText('On leave')).toBeInTheDocument();
  });
  it('AC-LV-014 with no leave the roster shows no marker', () => {
    open();
    expect(screen.queryByText('On leave')).toBeNull();
  });

  it('#3546 a failed leave read says leave is unknown, keeps the roster, and retries once', async () => {
    h.q = { data: undefined, isError: true, isFetching: false };
    open();
    expect(screen.getByRole('region', { name: /Crew one/ })).toBeInTheDocument();
    expect(screen.getByText('Ana')).toBeInTheDocument();
    expect(screen.getByTestId('roster-extras-notice')).toHaveTextContent("Couldn't load leave");
    expect(screen.queryByText('On leave')).toBeNull();
    const user = userEvent.setup();
    const retry = screen.getByRole('button', { name: 'Retry leave' });
    await user.click(retry);
    expect(h.refetch).toHaveBeenCalledOnce();
  });
  it('#3546 a pending leave read says it is checking; a disabled one stays silent', () => {
    h.q = { data: undefined, isError: false, isPending: true, isLoading: true, isFetching: true };
    const { unmount } = open();
    expect(screen.getByTestId('roster-extras-notice')).toHaveTextContent('Checking leave');
    expect(screen.queryByRole('button', { name: /Retry/ })).toBeNull();
    unmount();
    h.q = { data: undefined, isError: false, isPending: true, isLoading: false, isFetching: false };
    open();
    expect(screen.queryByTestId('roster-extras-notice')).toBeNull();
  });
  it('#3546 a second press while the retry runs sends nothing and focus stays on Retry', async () => {
    h.q = { data: undefined, isError: true, isFetching: true };
    open();
    const retry = screen.getByRole('button', { name: 'Retry leave' });
    retry.focus();
    await userEvent.setup().click(retry);
    expect(h.refetch).not.toHaveBeenCalled();
    expect(retry).toHaveFocus();
  });
  it('keeps the retry focused when a failed leave read returns to pending', async () => {
    h.q = { data: undefined, isError: true };
    const view = open();
    const retry = screen.getByRole('button', { name: 'Retry leave' });
    retry.focus();
    h.q = { data: undefined, isPending: true, isLoading: true, isFetched: true, isFetching: true };
    view.rerender(<MemoryRouter><ToastProvider><WorkOrderRoster /></ToastProvider></MemoryRouter>);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(h.refetch).not.toHaveBeenCalled();
  });
  it('stays silent if the leave read is disabled with an earlier error', () => {
    h.q = { data: undefined, isEnabled: false, isError: true };
    open();
    expect(screen.queryByTestId('roster-extras-notice')).toBeNull();
  });
  it('#3546 a successful empty answer shows no notice', () => {
    h.q = { isError: false, isFetching: false, isLoading: false };
    open();
    expect(screen.queryByTestId('roster-extras-notice')).toBeNull();
  });
  it('#3546 changing the day drops the failed notice of the earlier day', () => {
    h.q = { data: undefined, isError: true, isFetching: false };
    h.failDay = '2026-11-06';
    open();
    expect(screen.queryByTestId('roster-extras-notice')).toBeNull();
  });
});
