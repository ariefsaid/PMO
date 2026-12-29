import { describe, it, expect, vi } from 'vitest';
import { pickOption } from '@/src/test/pickCombobox';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/** #3101 — placing a crew that is open-ended on another work order offers to end that placement, in the same save. */
const h = vi.hoisted(() => ({
  replacing: vi.fn().mockResolvedValue(undefined),
  schedule: [] as unknown[],
}));
vi.mock('@/src/hooks/useCrews', () => ({
  useWorkOrderRoster: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useWorkOrderCrews: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useCrews: () => ({ data: [{ id: 'c1', code: 'CR-1', name: 'Crew one' }], isPending: false, isError: false }),
  useCrewAvailability: () => ({ data: {}, isPending: false, isError: false }),
  useCrewSchedule: (id: string | null) => ({ data: id ? h.schedule : undefined }),
  useCrewWorkOrders: () => ({ data: [{ id: 'wo1', wo_number: 'WO-1', title: 'Pipe rack' }, { id: 'wo2', wo_number: 'WO-2', title: 'Tank' }],
    isLoading: false, isError: false, refetch: vi.fn() }),
  useCrewMutations: () => ({ rosterReplacing: { mutateAsync: h.replacing }, endRoster: { mutateAsync: vi.fn() } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));

import { WorkOrderRoster } from './WorkOrderRoster';

const open = async () => {
  render(<MemoryRouter initialEntries={['/crews?view=roster&wo=wo1&date=2026-12-10']}><ToastProvider><WorkOrderRoster /></ToastProvider></MemoryRouter>);
  await userEvent.click(screen.getAllByRole('button', { name: 'Roster a crew' })[0]);
  await pickOption(within(screen.getByRole('dialog')).getByRole('combobox', { name: /^Crew/ }), /CR-1/);
};

describe('roster a crew that is open on another work order (#3101)', () => {
  it('offers to end the old placement and sends the choice with the save', async () => {
    h.schedule = [{ id: 'p2', work_order_id: 'wo2', crew_id: 'c1', valid_from: '2026-11-01', valid_to: null, version: 1 }];
    await open();
    expect(screen.getByText(/End the open placement on WO-2/)).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Roster a crew' }).at(-1)!);
    await waitFor(() => expect(h.replacing).toHaveBeenCalledWith({
      input: { work_order_id: 'wo1', crew_id: 'c1', valid_from: '2026-12-10', valid_to: null }, endOpen: true }));
  });
  it('sends the plain placement when the offer is declined', async () => {
    h.replacing.mockClear();
    h.schedule = [{ id: 'p2', work_order_id: 'wo2', crew_id: 'c1', valid_from: '2026-11-01', valid_to: null, version: 1 }];
    await open();
    await userEvent.click(screen.getByRole('checkbox'));
    await userEvent.click(screen.getAllByRole('button', { name: 'Roster a crew' }).at(-1)!);
    await waitFor(() => expect(h.replacing).toHaveBeenCalledWith(expect.objectContaining({ endOpen: false })));
  });
  it('makes no offer when the crew has no open placement elsewhere', async () => {
    h.schedule = [{ id: 'p3', work_order_id: 'wo2', crew_id: 'c1', valid_from: '2026-11-01', valid_to: '2026-11-30', version: 1 }];
    await open();
    expect(screen.queryByTestId('roster-end-old')).toBeNull();
  });
});
