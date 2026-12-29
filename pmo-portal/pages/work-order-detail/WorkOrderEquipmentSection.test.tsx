/** #3097 (first part): the machines on a work order are a record, and each shows the client's reference and pass status. */
/** ux3551: the machine picker searches the register on the server, so a machine past any page count is reachable. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';

const h = vi.hoisted(() => ({
  canEdit: true,
  rows: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  searchPages: {} as Record<string, Array<{ id: string; code: string; name: string }>>,
  loadMore: vi.fn(),
  assign: vi.fn().mockResolvedValue(undefined),
  unassign: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.canEdit }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' } }) }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useWorkOrderEquipment: () => h.rows,
  useAssignEquipmentToWorkOrder: () => ({ mutateAsync: h.assign, isPending: false }),
  useUnassignEquipmentFromWorkOrder: () => ({ mutateAsync: h.unassign, isPending: false }),
}));
vi.mock('@/src/hooks/useEquipmentAssetSearch', async () => {
  const React = await import('react');
  return {
    useEquipmentAssetSearch: (scope: { excludeIds?: readonly string[] }) => {
      const [query, setQuery] = React.useState('');
      const excluded = new Set(scope.excludeIds ?? []);
      return {
        rows: (h.searchPages[query] ?? h.searchPages[''] ?? []).filter((r) => !excluded.has(r.id)), status: 'ready',
        onQueryChange: (q: string) => setQuery(q), onOpenChange: () => undefined,
        onRetry: () => undefined, hasMore: false, onLoadMore: h.loadMore,
      };
    },
  };
});
vi.mock('@/src/hooks/useEquipmentAssetIdentities', () => ({
  useEquipmentAssetIdentityById: () => ({ data: undefined, isError: false, isFetching: false, refetch: () => undefined }),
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
  h.searchPages = { '': [{ id: 'a1', code: 'EX-1', name: 'Excavator' }, { id: 'a2', code: 'RD-2', name: 'Roller' }] };
  h.assign = vi.fn().mockResolvedValue(undefined);
  h.unassign = vi.fn().mockResolvedValue(undefined);
  h.loadMore = vi.fn();
});

describe('#3097 the machines on a work order', () => {
  it('AC-WOEQ-004 a machine on the order shows with the client reference and pass status', () => {
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    expect(screen.getByRole('heading', { name: 'Equipment on this work order' })).toHaveAttribute('id', 'wo-material-equipment'); // #3853: the tab's link row lands here
    const list = screen.getByRole('list', { name: 'Equipment on this work order' });
    expect(within(list).getByText('Excavator · EX-1')).toBeInTheDocument();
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
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine to put on this work order' }));
    await userEvent.click(await screen.findByRole('option', { name: /Roller · RD-2/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Put on order' }));
    await waitFor(() => expect(h.assign).toHaveBeenCalledWith({ work_order_id: 'w1', asset_id: 'a2' }));
    expect(await screen.findByText('Machine put on the work order')).toBeInTheDocument();
  });

  it('ux3551 a machine the loaded register pages never carried is found by typing its name', async () => {
    h.searchPages = { '': [{ id: 'a1', code: 'EX-1', name: 'Excavator' }], roll: [{ id: 'a-far', code: 'RD-FAR', name: 'Roller far away' }] };
    mount();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Machine to put on this work order' }));
    await screen.findByRole('option', { name: /Excavator · EX-1/ });
    // The register search answers the typed text on the server: the far machine arrives without a Load more click.
    await user.type(screen.getByRole('combobox', { name: /^search /i }), 'roll');
    const far = await screen.findByRole('option', { name: /Roller far away/ });
    await user.click(far);
    expect(screen.getByRole('combobox', { name: 'Machine to put on this work order' })).toHaveTextContent('Roller far away · RD-FAR');
    await user.click(screen.getByRole('button', { name: 'Put on order' }));
    await waitFor(() => expect(h.assign).toHaveBeenCalledWith({ work_order_id: 'w1', asset_id: 'a-far' }));
  });

  it('AC-WOEQ-002 the machines already on the order are not offered again', async () => {
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    await userEvent.click(screen.getByRole('combobox', { name: 'Machine to put on this work order' }));
    const offered = (await screen.findAllByRole('option')).map((option) => option.textContent);
    expect(offered).toEqual(['Roller · RD-2']);
    expect(offered.join(' ')).not.toContain('Excavator');
  });

  it('AC-WOEQ-002 an Engineer reads the list but cannot put a machine on it', () => {
    h.canEdit = false;
    h.rows = { ...h.rows, data: { rows: [row()], truncated: false } };
    mount();
    expect(screen.getByText('Excavator · EX-1')).toBeInTheDocument();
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

  describe('#3873 from a machine to the days it worked', () => {
    const mountWithCost = (costHref: string | null) => render(<MemoryRouter><WorkOrderEquipmentSection workOrderId="w1" workOrderStatus="Issued" costHref={costHref} /></MemoryRouter>);
    beforeEach(() => {
      h.rows = { ...h.rows, data: { rows: [row(), row({ id: 'we2', asset_id: 'a 2', asset: { code: 'RD-2', name: 'Roller', default_unit: 'days', client_ref: null, client_pass_status: 'not_required' } })], truncated: false } };
    });
    it('links each machine to its cost lines, in the words of its default unit', () => {
      mountWithCost('/work-orders/w1/cost');
      const hours = screen.getByRole('link', { name: 'View hours worked Excavator · EX-1' });
      expect(hours).toHaveTextContent('View hours worked');
      expect(hours).toHaveAttribute('href', '/work-orders/w1/cost?machine=a1');
      expect(screen.getByRole('link', { name: 'View days worked Roller · RD-2' })).toHaveAttribute('href', '/work-orders/w1/cost?machine=a%202');
      expect(screen.getByRole('button', { name: 'Take EX-1 off this work order' })).toBeVisible();
    });
    it('shows no link to a reader who may not see cost and plan', () => {
      mountWithCost(null);
      expect(screen.getByText('Excavator · EX-1')).toBeVisible();
      expect(screen.queryByRole('link')).toBeNull();
    });
  });
});
