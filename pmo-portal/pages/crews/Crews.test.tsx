import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

/**
 * #2706 — the Crews page offers the rate view only once an organisation sets a target (AC-ATR-001): an existing
 * organisation that never sets one sees the page exactly as it was. The view itself is proven in
 * `AttendanceRate.test.tsx`; the counting in `supabase/tests/attendance_rate.test.sql`.
 */
const h = vi.hoisted(() => ({ target: null as number | null | undefined, canRate: true, isPending: false, isError: false, isFetching: false, isFetched: false, refetch: vi.fn() }));

vi.mock('@/src/hooks/useAttendanceRate', () => ({ useAttendanceTarget: () => ({ data: h.target, isPending: h.isPending, isError: h.isError, isFetching: h.isFetching, isFetched: h.isFetched, refetch: h.refetch }) }));
vi.mock('@/src/auth/usePermission', () => ({
  usePermission: () => (action: string, entity: string) => entity === 'attendanceRate' && action === 'view' ? h.canRate : false,
}));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Admin' as const, effectiveRole: 'Admin' as const }),
}));
vi.mock('./CrewList', () => ({ CrewList: () => <div>crew master</div> }));
// #2704's loans card and #2705's check-in card are siblings of the views above: each reads the toast provider
// (and loans also the record queries) and owns its own suite, so this page test holds them inert like the rest.
vi.mock('./CrewLoans', () => ({ CrewLoans: () => <div>crew loans</div> }));
vi.mock('./CheckInRequests', () => ({ CheckInRequests: () => null }));
vi.mock('./WorkOrderRoster', () => ({ WorkOrderRoster: () => <div>roster view</div> }));
vi.mock('./AttendanceTick', () => ({ AttendanceTick: () => <div>attendance tick</div> }));
vi.mock('./CrewImports', () => ({ CrewImports: () => <div>crew imports</div> }));

vi.mock('./CheckInSettings', () => ({ CheckInSettings: () => null }));
vi.mock('./AttendanceRate', () => ({ default: () => <div>rate view</div> }));

import CrewsPage from './Crews';

const renderPage = (url = '/crews') => render(<MemoryRouter initialEntries={[url]}><CrewsPage /></MemoryRouter>);

beforeEach(() => {
  h.target = null;
  h.canRate = true;
  h.isPending = false;
  h.isError = false;
  h.isFetching = false;
  h.isFetched = false;
  h.refetch = vi.fn();
});

describe('the Crews page and the rate view (#2706)', () => {
  it('AC-ATR-001 offers no Rate tab while the organisation has no target', () => {
    renderPage();
    expect(screen.getByRole('tab', { name: 'Crews' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Attendance rate' })).toBeNull();
    expect(screen.getByText('crew master')).toBeInTheDocument();
  });

  it('AC-ATR-001 adds the Rate tab once a target is set, and the address opens it', async () => {
    h.target = 90;
    const user = userEvent.setup();
    renderPage();
    const tab = screen.getByRole('tab', { name: 'Attendance rate' });
    await user.click(tab);
    expect(screen.getByText('rate view')).toBeInTheDocument();
  });

  it('falls back to the crew master when a rate link is opened without a target', () => {
    renderPage('/crews?view=rate');
    expect(screen.queryByText('rate view')).toBeNull();
    expect(screen.getByText('crew master')).toBeInTheDocument();
  });

  it('#3546 keeps the Rate tab when the target could not be read, and the tab offers Retry', async () => {
    h.target = undefined;
    h.isError = h.isFetched = true;
    renderPage();
    expect(screen.getByText('crew master')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Attendance rate' }));
    expect(screen.getByText('The attendance rate could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('#3546 a direct rate link keeps its tab selected while the target is read', () => {
    h.target = undefined;
    h.isPending = h.isFetching = true;
    renderPage('/crews?view=rate');
    expect(screen.getByRole('tab', { name: 'Attendance rate' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
  });

  it('#3546 shows no Rate tab after a failed read to a role that cannot read the report', () => {
    h.target = undefined;
    h.isError = true;
    h.canRate = false;
    renderPage();
    expect(screen.queryByRole('tab', { name: 'Attendance rate' })).toBeNull();
  });

  it('offers no Rate tab to a role that cannot read the report', () => {
    h.target = 90;
    h.canRate = false;
    renderPage();
    expect(screen.queryByRole('tab', { name: 'Attendance rate' })).toBeNull();
  });

  const unrelated = () => {
    for (const x of ['crew master', 'crew imports', 'crew loans']) expect(screen.queryByText(x)).toBeNull();
    expect(screen.queryByRole('button', { name: /new crew/i })).toBeNull();
  };

  it('holds the unrelated crew parts back while a direct rate link waits for the target', () => {
    h.target = undefined;
    h.isPending = true;
    h.isFetching = true;
    renderPage('/crews?view=rate');
    unrelated();
    expect(screen.queryByText('rate view')).toBeNull();
    expect(screen.getByRole('tab', { name: 'Roster' })).toBeInTheDocument();
  });

  it('shows one retry of the target alone when the read fails, ignores a busy press and keeps focus', async () => {
    h.target = undefined;
    h.isError = true;
    const user = userEvent.setup();
    const { rerender } = renderPage('/crews?view=rate');
    unrelated();
    expect(screen.getByText('The attendance rate could not be loaded.')).toBeInTheDocument();
    const retry = screen.getByRole('button', { name: 'Retry' });
    await user.click(retry);
    expect(h.refetch).toHaveBeenCalledTimes(1);
    h.isFetching = true;
    rerender(<MemoryRouter initialEntries={['/crews?view=rate']}><CrewsPage /></MemoryRouter>);
    expect(retry).toBeInTheDocument();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveFocus();
    await user.click(retry);
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps keyboard focus when the failed target changes back to pending during retry', async () => {
    h.target = undefined;
    h.isError = h.isFetched = true;
    const { rerender } = renderPage('/crews?view=rate');
    const retry = screen.getByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    h.isError = false;
    h.isFetching = h.isPending = true;
    rerender(<MemoryRouter initialEntries={['/crews?view=rate']}><CrewsPage /></MemoryRouter>);
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    await userEvent.keyboard('{Enter}');
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps the rate view through a background refresh of a known target', () => {
    h.target = 90;
    h.isFetching = true;
    renderPage('/crews?view=rate');
    expect(screen.getByText('rate view')).toBeInTheDocument();
  });

  it('a confirmed null target still falls back to the crew master', () => {
    h.target = null;
    renderPage('/crews?view=rate');
    expect(screen.getByText('crew master')).toBeInTheDocument();
  });

  it('a later tab choice wins over the pending rate wait', async () => {
    h.target = undefined;
    h.isPending = true;
    const user = userEvent.setup();
    renderPage('/crews?view=rate');
    await user.click(screen.getByRole('tab', { name: 'Roster' }));
    expect(screen.getByText('roster view')).toBeInTheDocument();
  });

  it('does not wait for a role that cannot read the report', () => {
    h.target = undefined;
    h.isPending = true;
    h.canRate = false;
    renderPage('/crews?view=rate');
    expect(screen.getByText('crew master')).toBeInTheDocument();
  });
});
