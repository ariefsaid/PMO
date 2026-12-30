/** #3952: the work order form carries a short name and, while the organisation keeps a live type, a type. */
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

const FAB = { id: 't-fab', label: 'Fabrication', archived_at: null };
const OLD = { id: 't-old', label: 'Retired type', archived_at: '2026-01-01' };
const NONE: WorkOrderLists = { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false };
const WITH_TYPES: WorkOrderLists = { ...NONE, types: [FAB, OLD], liveTypes: [FAB] };

const draft = (over: Partial<WorkOrderRow> = {}) => ({
  id: 'wo-1', org_id: 'o', project_id: 'p1', title: 'Phase 1', description: null, client_po_number: null, status: 'Draft',
  order_date: null, start_date: null, end_date: null, area_id: null, group_id: null, short_name: null, work_order_type_id: null, ...over,
}) as unknown as WorkOrderRow;

const onCreate = vi.fn();
const onUpdate = vi.fn();
const renderForm = (workOrder: WorkOrderRow | null) =>
  render(<WorkOrderFormModal workOrder={workOrder} project={{options: [{value: 'p1', label: 'Works', currency: 'USD', tax: {treatment: 'exclusive', rate: 0, numerator: 1, denominator: 1}}], lockedId: 'p1'}} currencySymbolPrefix="$" onClose={vi.fn()} onCreate={onCreate} onUpdate={onUpdate} />);

beforeEach(() => { h.lists = NONE; onCreate.mockReset().mockResolvedValue(undefined); onUpdate.mockReset().mockResolvedValue(undefined); });

describe('short name and type on the work order form', () => {
  it('a new work order with neither value sends neither, and the type picker is absent without a live type', async () => {
    renderForm(null);
    expect(screen.queryByRole('combobox', { name: /^Type/ })).not.toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 2');
    await userEvent.type(screen.getByTestId('wo-order-value'), '500');
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('shortName');
    expect(onCreate.mock.calls[0][0]).not.toHaveProperty('workOrderTypeId');
  });

  it('sends the short name and the chosen type on create, and offers only live types', async () => {
    h.lists = WITH_TYPES;
    renderForm(null);
    const type = screen.getByRole('combobox', { name: /^Type/ });
    expect(await optionNames(type)).toEqual(['Fabrication']);
    await userEvent.type(screen.getByLabelText(/Title/), 'Phase 2');
    await userEvent.type(screen.getByTestId('wo-order-value'), '500');
    await userEvent.type(screen.getByLabelText(/Short name/), ' Jetty fab ');
    await pickOption(type, /Fabrication/);
    await userEvent.click(screen.getByRole('button', { name: 'Create draft' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalled());
    expect(onCreate.mock.calls[0][0]).toMatchObject({ shortName: 'Jetty fab', workOrderTypeId: 't-fab' });
  });

  it('refuses a short name of 41 characters and names the limit', async () => {
    renderForm(draft());
    await userEvent.type(screen.getByLabelText(/Short name/), 'x'.repeat(41));
    await userEvent.click(screen.getByRole('button', { name: 'Save work order' }));
    expect((await screen.findAllByText('A short name has at most 40 characters')).length).toBeGreaterThan(0);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('an edit keeps the archived type the work order already names, and clearing the short name sends null', async () => {
    h.lists = WITH_TYPES;
    renderForm(draft({ work_order_type_id: 't-old', short_name: 'Old name' }));
    const type = screen.getByRole('combobox', { name: /^Type/ });
    expect(await optionNames(type)).toEqual(['Fabrication', 'Retired type']);
    await userEvent.clear(screen.getByLabelText(/Short name/));
    await userEvent.click(screen.getByRole('button', { name: 'Save work order' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1]).toMatchObject({ shortName: null });
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('workOrderTypeId');
  });

  it('an unchanged save of a work order that has both values sends neither, so no extra call follows', async () => {
    h.lists = WITH_TYPES;
    renderForm(draft({ work_order_type_id: 't-fab', short_name: 'Jetty fab' }));
    await userEvent.type(screen.getByLabelText(/Title/), ' b');
    await userEvent.click(screen.getByRole('button', { name: 'Save work order' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('shortName');
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('workOrderTypeId');
  });

  it('an edit that changes only the type sends only the type', async () => {
    h.lists = WITH_TYPES;
    renderForm(draft({ short_name: 'Jetty fab' }));
    await pickOption(screen.getByRole('combobox', { name: /^Type/ }), /Fabrication/);
    await userEvent.click(screen.getByRole('button', { name: 'Save work order' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalled());
    expect(onUpdate.mock.calls[0][1]).toMatchObject({ workOrderTypeId: 't-fab' });
    expect(onUpdate.mock.calls[0][1]).not.toHaveProperty('shortName');
  });
});
