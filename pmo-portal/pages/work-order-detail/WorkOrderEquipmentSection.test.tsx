/** #3097 (first part): the machines on a work order are a record, and each shows the client's reference and pass status. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  canEdit: true,
  rows: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  assets: [] as Array<{ id: string; code: string; name: string }>,
  assign: vi.fn().mockResolvedValue(undefined),
  unassign: vi.fn().mockResolvedValue(undefined),
  more: vi.fn(),
  hasNextPage: false,
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canEdit }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useWorkOrderEquipment: () => h.rows,
  useEquipmentAssetPages: () => ({ data: { pages: [{ rows: h.assets, truncated: h.hasNextPage }] }, hasNextPage: h.hasNextPage, isFetchingNextPage: false, fetchNextPage: h.more }),
  useAssignEquipmentToWorkOrder: () => ({ mutateAsync: h.assign, isPending: false }),
  useUnassignEquipmentFromWorkOrder: () => ({ mutateAsync: h.unassign, isPending: false }),
}));

import { WorkOrderEquipmentSection } from './WorkOrderEquipmentSection';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'we1', work_order_id: 'w1', asset_id: 'a1', assigned_at: '2026-12-01T00:00:00Z',
  asset: { code: 'EX-1', name: 'Excavator', default_unit: 'hours', client_ref: 'CL-77', client_pass_status: 'approved' },
  ...over,
});
const mount = (status = 'Issued') => render(<WorkOrderEquipmentSection workOrderId="w1" workOrderStatus={status} />);

beforeEach(() => {
  h.canEdit = true;
  h.rows = { data: { rows: [], truncated: false }, isPending: false, isError: false, refetch: vi.fn() };
  h.assets = [{ id: 'a1', code: 'EX-1', name: 'Excavator' }, { id: 'a2', code: 'RD-2', name: 'Roller' }];
  h.assign = vi.fn().mockResolvedValue(undefined);
  h.unassign = vi.fn().mockResolvedValue(undefined);
  h.more = vi.fn();
  h.hasNextPage = false;
});

describe('#3097 the machines on a work order', () => {
  it('AC-WOEQ-004 a machine on the order shows with the client reference and pass status', () => {
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    const list = screen.getByRole('list', { name: 'Equipment on this work order' });
    expect(within(list).getByText('EX-1 · Excavator')).toBeInTheDocument();
    expect(within(list).getByText('CL-77')).toBeInTheDocument();
    expect(within(list).getByText('Approved')).toBeInTheDocument();
  });

  it('AC-WOEQ-007 a machine with no client facts says so rather than showing a blank', () => {
    h.rows = { ...h.rows, data: { rows: [row(), row({ id: 'we2', asset_id: 'a2', asset: { code: 'RD-2', name: 'Roller', default_unit: 'hours', client_ref: null, client_pass_status: 'not_required' } })], truncated: false } };
    mount();
    expect(screen.getByText('Not required')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('AC-WOEQ-001 an order with no machine shows an empty state, not an empty list frame', () => {
    mount();
    expect(screen.getByText('No machine is on this work order yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('AC-WOEQ-002 a Project Manager puts a machine on the order', async () => {
    mount();
    await userEvent.selectOptions(screen.getByLabelText('Machine to put on this work order'), 'a2');
    await userEvent.click(screen.getByRole('button', { name: 'Put on order' }));
    await waitFor(() => expect(h.assign).toHaveBeenCalledWith({ work_order_id: 'w1', asset_id: 'a2' }));
    expect(await screen.findByText('Machine put on the work order')).toBeInTheDocument();
  });

  it('AC-WOEQ-002 a machine past the loaded register pages is one click away, not silently missing', async () => {
    h.hasNextPage = true;
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Load more machines' }));
    expect(h.more).toHaveBeenCalled();
  });

  it('AC-WOEQ-002 the machines already on the order are not offered again', () => {
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    const picker = screen.getByLabelText('Machine to put on this work order');
    const offered = within(picker).getAllByRole('option').map((option) => option.textContent);
    expect(offered).toEqual(['Choose a machine', 'RD-2 · Roller']);
  });

  it('AC-WOEQ-002 an Engineer reads the list but cannot put a machine on it', () => {
    h.canEdit = false;
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    expect(screen.getByText('EX-1 · Excavator')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Put on order' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Machine to put on this work order')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /off this work order/ })).not.toBeInTheDocument();
  });

  it('AC-WOEQ-005 taking a machine off archives the record', async () => {
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    await userEvent.click(screen.getByRole('button', { name: 'Take EX-1 off this work order' }));
    await waitFor(() => expect(h.unassign).toHaveBeenCalledWith('we1'));
  });

  it('AC-WOEQ-003 a cancelled work order offers no way to put a machine on it', () => {
    mount('Cancelled');
    expect(screen.queryByRole('button', { name: 'Put on order' })).not.toBeInTheDocument();
  });
});
