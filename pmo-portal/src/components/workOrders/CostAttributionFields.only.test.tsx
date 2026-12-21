import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import React from 'react';

/** The timesheet new row puts the SPK and the discipline pickers in separate grid cells. */
const h = vi.hoisted(() => ({
  workOrders: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
  disciplines: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrders: () => h.workOrders }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => h.disciplines }));
vi.unmock('@/src/components/workOrders/CostAttributionFields');

import { CostAttributionFields } from './CostAttributionFields';

beforeEach(() => {
  h.workOrders.data = [{ id: 'wo1', wo_number: 'WO-001', title: 'Pipe rack', status: 'Issued', client_po_number: null }];
  h.disciplines.data = [{ id: 'd1', code: 'CIV', name: 'Civil' }];
});

describe('CostAttributionFields with one picker', () => {
  it('draws only the work-order picker and still fills a sole work order', () => {
    const onChange = vi.fn();
    render(<CostAttributionFields only="workOrder" projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSoleWorkOrder requireWorkOrder />);
    expect(screen.getByRole('combobox', { name: 'Work order' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Discipline' })).not.toBeInTheDocument();
    expect(onChange).toHaveBeenCalledWith({ workOrderId: 'wo1', disciplineId: null });
  });

  it('draws only the discipline picker and never changes the work order', () => {
    const onChange = vi.fn();
    const { rerender } = render(<CostAttributionFields only="discipline" projectId="p1" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={onChange} preselectSoleWorkOrder />);
    expect(screen.getByRole('combobox', { name: 'Discipline' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Work order' })).not.toBeInTheDocument();
    rerender(<CostAttributionFields only="discipline" projectId="p2" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={onChange} preselectSoleWorkOrder />);
    expect(onChange).not.toHaveBeenCalled();
  });
});
