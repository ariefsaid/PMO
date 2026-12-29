import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { pickOption } from '@/src/test/pickCombobox';
import { MemoryRouter } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { resetActiveLocale, setActiveLocale, setActiveOrgTimezone } from '@/src/lib/locale/activeLocale';

const h = vi.hoisted(() => ({
  role: 'Project Manager' as string,
  roster: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  placements: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  rosterArgs: [] as unknown[], rosterReplacing: vi.fn(),
}));
vi.mock('@/src/hooks/useCrews', () => ({
  useWorkOrderRoster: (wo: string | null, date: string | null) => { h.rosterArgs.push([wo, date]); return h.roster; },
  useWorkOrderCrews: () => h.placements,
  useCrews: () => ({ data: [{ id: 'c1', code: 'CR-1', name: 'Crew one' }], isPending: false, isError: false }),
  useCrewWorkOrders: () => ({ data: [{ id: 'wo1', wo_number: 'WO-1', title: 'Pipe rack' }], isLoading: false, isError: false, refetch: vi.fn() }),
  useCrewAvailability: () => ({ data: {}, isPending: false, isError: false }),
  useCrewSchedule: () => ({ data: [] }),
  useCrewMutations: () => ({ roster: { mutateAsync: vi.fn() }, endRoster: { mutateAsync: vi.fn() }, rosterReplacing: { mutateAsync: h.rosterReplacing } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));

import { WorkOrderRoster } from './WorkOrderRoster';

const renderAt = (url: string) => render(<MemoryRouter initialEntries={[url]}><ToastProvider><WorkOrderRoster /></ToastProvider></MemoryRouter>);

describe('work-order roster for a date (#2528)', () => {
  beforeEach(() => {
    h.rosterArgs = [];
    h.roster = {
      data: [{
        crew_id: 'c1', crew_code: 'CR-1', crew_name: 'Crew one', field_controller_id: null,
        members: [
          { worker_id: 'w1', display_name: 'Ana', kind: 'own', has_login: true, standard_role_id: 'r1' },
          { worker_id: 'w2', display_name: 'Budi', kind: 'vendor', has_login: false, standard_role_id: 'r2' },
        ],
        roles: [
          { standard_role_id: 'r1', name: 'Foreman', headcount: 1, placed: 1, shortfall: 0 },
          { standard_role_id: 'r2', name: 'Welder', headcount: 3, placed: 1, shortfall: 2 },
        ],
        shortfall: 2,
      }],
      isPending: false, isError: false, refetch: vi.fn(),
    };
  });

  it('AC-CRW-004 the roster for a date shows each crew\'s members and its role shortfall', () => {
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    expect(h.rosterArgs).toContainEqual(['wo1', '2026-11-05']);
    const crew = screen.getByRole('region', { name: /Crew one/ });
    expect(within(crew).getByText('Ana')).toBeInTheDocument();
    expect(within(crew).getByText('Budi')).toBeInTheDocument();
    const welder = within(crew).getByRole('row', { name: /^Welder/ });
    expect(within(welder).getByText('1 of 3')).toBeInTheDocument();
    expect(within(welder).getByText('2 short')).toBeInTheDocument();
    expect(within(within(crew).getByRole('row', { name: /^Foreman/ })).queryByText(/short/)).toBeNull();
    expect(within(crew).getByText('2 short in total')).toBeInTheDocument();
  });

  it('a roster ending before it starts: the browser does not stop the press, the message is at the end date, focus is there and nothing is sent', async () => {
    h.roster = { ...h.roster, data: [] };
    h.rosterReplacing.mockClear();
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Roster a crew' })[0]);
    const dialog = within(screen.getByRole('dialog'));
    await pickOption(dialog.getByRole('combobox', { name: /^Crew/ }), /CR-1/);
    const to = dialog.getByLabelText(/^To/);
    await user.type(to, '2026-11-01');
    await user.tab();
    const submit = dialog.getByRole('button', { name: 'Roster a crew' });
    expect(submit.closest('form')).toHaveAttribute('novalidate');
    await user.click(submit);
    expect(to).toHaveAccessibleDescription(/Choose a date on or after/);
    await waitFor(() => expect(to).toHaveFocus());
    expect(h.rosterReplacing).not.toHaveBeenCalled();
  });

  it('AC-CRW-004 with no crew rostered that day it says so and offers to roster one', () => {
    h.roster = { ...h.roster, data: [] };
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    expect(screen.getByText('No crew serves this work order that day')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Roster a crew' }).length).toBeGreaterThan(0);
  });

  it('fix/walk-people item 6: people whose crew role was never set are named, with why the figures are short and where to fix it', () => {
    const crewData = (h.roster.data as Array<{ members: unknown[] }>)[0];
    crewData.members.push({ worker_id: 'w3', display_name: 'Citra', kind: 'own', has_login: false, standard_role_id: null });
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    const crew = screen.getByRole('region', { name: /Crew one/ });
    expect(within(crew).getByText('Crew role not set')).toBeInTheDocument();
    expect(within(crew).getByTestId('roster-no-role-note')).toHaveTextContent('Not counted above: 1 with no crew role set');
    expect(within(crew).getByRole('link', { name: 'Set their crew role under Crews' })).toHaveAttribute('href', '/crews');
    expect(within(crew).queryByText('Role')).toBeNull();
  });

  it('fix/walk-people item 11: the roster opens on the work order used last when the address names none', () => {
    window.localStorage.setItem('pmo.crews.lastWorkOrder', 'wo1');
    renderAt('/crews?view=roster');
    expect(h.rosterArgs.some((a) => (a as unknown[])[0] === 'wo1')).toBe(true);
    window.localStorage.removeItem('pmo.crews.lastWorkOrder');
  });

  it('#1126 with no date in the address the roster opens on the organisation\'s day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-25T18:00:00Z'));
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'Asia/Jakarta' });
    setActiveOrgTimezone('Asia/Jakarta');
    try {
      renderAt('/crews?view=roster&wo=wo1');
      expect(h.rosterArgs).toContainEqual(['wo1', '2026-11-26']);
    } finally {
      resetActiveLocale();
      vi.useRealTimers();
    }
  });

  it('asks for a work order first', () => {
    renderAt('/crews?view=roster');
    expect(screen.getByText('Choose a work order to see who serves it')).toBeInTheDocument();
  });

  it('#2976 a failed placements read shows retry instead of claiming no crew is rostered', async () => {
    const refetch = vi.fn();
    h.placements = { data: undefined as unknown as unknown[], isPending: false, isError: true, refetch };
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    expect(screen.getByText('Roster placements could not be loaded.').closest('[role="alert"]')).toBeInTheDocument();
    expect(screen.queryByText('No crew has been rostered here')).toBeNull();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });

  it('#2976 a successful empty placements read keeps the genuine empty message', () => {
    h.placements = { data: [], isPending: false, isError: false, refetch: vi.fn() };
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    expect(screen.getByText('No crew has been rostered here')).toBeInTheDocument();
    expect(screen.queryByText('Roster placements could not be loaded.')).toBeNull();
  });

  it('#2976 a failed placements refresh keeps loaded rows visible alongside Retry', async () => {
    const refetch = vi.fn();
    h.placements = {
      data: [{ id: 'p1', crew_id: 'c1', work_order_id: 'wo1', valid_from: '2026-11-01', valid_to: null, version: 1 }],
      isPending: false,
      isError: true,
      refetch,
    };
    renderAt('/crews?view=roster&wo=wo1&date=2026-11-05');
    expect(screen.getByText('Roster placements could not be loaded.').closest('[role="alert"]')).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Crew one/ })).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: 'Retry' }));
    expect(refetch).toHaveBeenCalledOnce();
  });
});
