/** #2668 AC-WAG-008 — the work-order form offers area and group pickers only while the organisation keeps such a list. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import type { WorkOrderRow } from '@/src/lib/db/workOrders';
import type { WorkOrderLists } from '@/src/hooks/useWorkOrderLists';

const h = vi.hoisted(() => ({ lists: null as unknown }));
vi.mock('@/src/hooks/useWorkOrderLists', () => ({ useWorkOrderLists: () => h.lists }));
import { optionNames, pickOption } from '@/src/test/pickCombobox';
import WorkOrderFormModal from '../WorkOrderFormModal';

const e = (id: string, name: string, archived_at: string | null = null) => ({ id, code: id, name, archived_at });
const NONE: WorkOrderLists = { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false };
const AREAS = [e('a-n', 'North'), e('a-old', 'Retired', '2026-01-01')];
const WITH_AREAS: WorkOrderLists = { areas: AREAS, groups: [], liveAreas: [AREAS[0]], liveGroups: [], hasLists: true };

const draft = (over: Partial<WorkOrderRow> = {}) => ({
  id: 'wo-1', org_id: 'o', project_id: 'p1', title: 'Phase 1', description: null, client_po_number: null, status: 'Draft',
  order_date: null, start_date: null, end_date: null, area_id: null, group_id: null, ...over,
}) as unknown as WorkOrderRow;

const onCreate = vi.fn();
const onUpdate = vi.fn();
const renderForm = (workOrder: WorkOrderRow | null) =>
  render(<WorkOrderFormModal workOrder={workOrder} project={{options: [{value: 'p1', label: 'Works', currency: 'USD', tax: {treatment: 'exclusive', rate: 0, numerator: 1, denominator: 1}}], lockedId: 'p1'}} currencySymbolPrefix="$" onClose={vi.fn()} onCreate={onCreate} onUpdate={onUpdate} />);

beforeEach(() => { h.lists = NONE; onCreate.mockReset().mockResolvedValue(undefined); onUpdate.mockReset().mockResolvedValue(undefined); });

describe('AC-WAG-008 area and group pickers', () => {
  it('AC-WAG-008 shows no picker, and sends no area or group, when the organisation has no lists', async () => {
    renderForm(draft());
    expect(screen.queryByRole('combobox', { name: /^Area/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /^Group/ })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Title/), ' b');
    await userEvent.click(screen.getByRole('button', { name: 'Save work order' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('areaId');
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('groupId');
  });

  it('AC-WAG-008 lists only live areas (no group picker without live groups) and sends the chosen area on create', async () => {
    h.lists = WITH_AREAS;
    renderForm(null);
    const area = screen.getByRole('combobox', { name: /^Area/ });
    expect(screen.queryByRole('combobox', { name: /^Group/ })).not.toBeInTheDocument();
    expect(await optionNames(area)).toEqual(['North']);
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 2');
    await userEvent.type(screen.getByTestId('wo-order-value'), '500');
    await pickOption(area, /North/);
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).toMatchObject({ areaId: 'a-n' });
  });

  it('AC-WAG-008 keeps an archived area the work order already names in its own picker, and can clear it', async () => {
    h.lists = WITH_AREAS;
    renderForm(draft({ area_id: 'a-old' }));
    const area = screen.getByRole('combobox', { name: /^Area/ });
    expect(area).toHaveTextContent(/Retired/);
    await userEvent.click(screen.getByRole('button', { name: /Clear area/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Save work order' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1]).toMatchObject({ areaId: null });
  });
});
