import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

/**
 * AC-WCA-014 — the shared work-order and discipline pickers (#2517). A user picks one of the project's open work
 * orders (never a cancelled one) and one of the org's disciplines; with no project the work-order picker is
 * unavailable and says why; moving the record to another project drops the old project's work order.
 */
const h = vi.hoisted(() => ({
  workOrders: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
  disciplines: { data: [] as unknown[], isLoading: false, isError: false, refetch: vi.fn() },
  projectArg: [] as string[],
  workEnabled: true,
  disciplinesEnabled: true,
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: (projectId: string, enabled = true) => { h.projectArg.push(projectId); h.workEnabled = enabled; return h.workOrders; },
}));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: (enabled = true) => { h.disciplinesEnabled = enabled; return h.disciplines; } }));
vi.unmock('@/src/components/workOrders/CostAttributionFields'); // test/setup.ts stubs it for the page suites

import { CostAttributionFields } from './CostAttributionFields';

beforeEach(() => {
  h.projectArg.length = 0;
  h.workOrders.data = [
    { id: 'wo1', wo_number: 'WO-001', title: 'Pipe rack', status: 'Issued', client_po_number: 'PO-9' },
    { id: 'wo2', wo_number: null, title: 'Tie-ins', status: 'Draft', client_po_number: null },
    { id: 'wo3', wo_number: 'WO-003', title: 'Scrapped scope', status: 'Cancelled', client_po_number: null },
  ];
  h.disciplines.data = [{ id: 'd1', code: 'CIV', name: 'Civil' }, { id: 'd2', code: 'MEC', name: 'Mechanical' }];
});

describe('AC-WCA-014 CostAttributionFields', () => {
  it('hides the project-level clear when a timesheet row requires a work order', () => {
    const { rerender } = render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={vi.fn()} requireWorkOrder />);
    expect(screen.getByRole('combobox', { name: 'Work order' })).toHaveTextContent('Choose a work order');
    expect(screen.queryByText('Project level')).not.toBeInTheDocument();
    rerender(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={vi.fn()} requireWorkOrder />);
    expect(screen.queryByRole('button', { name: /clear work order/i })).not.toBeInTheDocument();
    rerender(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /clear work order/i })).toBeInTheDocument();
  });
  it('keeps both pickers visible and disabled while their reads are deferred', () => {
    const onChange = vi.fn();
    h.workOrders.data = [{ id: 'wo1', status: 'Issued', title: 'One' }];
    const { rerender } = render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle enabled={false} />);
    expect(h.workEnabled).toBe(false);
    expect(h.disciplinesEnabled).toBe(false);
    expect(screen.getByRole('combobox', { name: 'Work order' })).toBeDisabled();
    expect(onChange).not.toHaveBeenCalled();
    rerender(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(h.workEnabled).toBe(true);
    expect(h.disciplinesEnabled).toBe(true);
    expect(onChange).toHaveBeenCalledWith({ workOrderId: 'wo1', disciplineId: null });
  });
  it('AC-WCA-014 offers the project\'s open work orders, never a cancelled one, and picks one', async () => {
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Work order' }));
    expect(await screen.findByRole('option', { name: /WO-001/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Tie-ins/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /WO-003/ })).toBeNull();
    await userEvent.click(screen.getByRole('option', { name: /WO-001/ }));
    expect(onChange).toHaveBeenLastCalledWith({ workOrderId: 'wo1', disciplineId: null });
    expect(h.projectArg).toContain('p1');
  });

  it('AC-WCA-014 picks a discipline from the org\'s list', async () => {
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Discipline' }));
    await userEvent.click(await screen.findByRole('option', { name: /Mechanical/ }));
    expect(onChange).toHaveBeenLastCalledWith({ workOrderId: 'wo1', disciplineId: 'd2' });
  });

  it('AC-WCA-014 without a project the work-order picker is unavailable and says why', () => {
    render(<CostAttributionFields projectId={null} value={{ workOrderId: null, disciplineId: null }} onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Work order' })).toBeDisabled();
    expect(screen.getByText('Choose a project to pick one of its work orders.')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Discipline' })).not.toBeDisabled();
  });

  it('AC-WCA-014 moving to another project drops the old project\'s work order, keeps the discipline', () => {
    const onChange = vi.fn();
    const { rerender } = render(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo1', disciplineId: 'd1' }} onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();
    rerender(<CostAttributionFields projectId="p2" value={{ workOrderId: 'wo1', disciplineId: 'd1' }} onChange={onChange} />);
    expect(onChange).toHaveBeenCalledWith({ workOrderId: null, disciplineId: 'd1' });
  });
});

describe('JOB-TS-WO: the work order is chosen for the person when there is only one', () => {
  const one = [{ id: 'wo1', wo_number: 'WO-001', title: 'Pipe rack', status: 'Issued', client_po_number: null }];
  const twoIssued = [
    { id: 'wo1', wo_number: 'WO-001', title: 'Pipe rack', status: 'Issued', client_po_number: null },
    { id: 'wo2', wo_number: 'WO-002', title: 'Tie-ins', status: 'Issued', client_po_number: null },
  ];
  const issuedAndClosed = [
    { id: 'wo1', wo_number: 'WO-001', title: 'Pipe rack', status: 'Issued', client_po_number: null },
    { id: 'wo-closed', wo_number: 'WO-099', title: 'Completed early works', status: 'Closed', client_po_number: null },
  ];
  const closedOnly = [
    { id: 'wo-closed', wo_number: 'WO-099', title: 'Completed early works', status: 'Closed', client_po_number: null },
  ];

  it('defaults a sole selectable work order but not one among several for a new timesheet row', () => {
    const onChange = vi.fn();
    h.workOrders.data = closedOnly;
    const { unmount } = render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSoleWorkOrder />);
    expect(onChange).toHaveBeenCalledWith({ workOrderId: 'wo-closed', disciplineId: null });
    unmount();
    onChange.mockClear();
    h.workOrders.data = issuedAndClosed;
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSoleWorkOrder />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('preselects the only open work order, once', () => {
    h.workOrders.data = one;
    const onChange = vi.fn();
    const { rerender } = render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).toHaveBeenCalledWith({ workOrderId: 'wo1', disciplineId: null });
    onChange.mockClear();
    // The person clears it: their choice stands, it is not chosen again.
    rerender(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does nothing with two open work orders, or when not asked to', () => {
    h.workOrders.data = twoIssued;
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).not.toHaveBeenCalled();
    h.workOrders.data = one;
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Issued+Closed selects Issued (closed orders do not count toward single-open preselection)', () => {
    h.workOrders.data = issuedAndClosed;
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).toHaveBeenCalledWith({ workOrderId: 'wo1', disciplineId: null });
  });

  it('Closed-only makes no selection', () => {
    h.workOrders.data = closedOnly;
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('two Issued makes no selection', () => {
    h.workOrders.data = twoIssued;
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('deliberate manual Closed is still offered in options and selectable', async () => {
    h.workOrders.data = issuedAndClosed;
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: null, disciplineId: null }} onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Work order' }));
    expect(await screen.findByRole('option', { name: /WO-001/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /WO-099/ })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /WO-099/ }));
    expect(onChange).toHaveBeenLastCalledWith({ workOrderId: 'wo-closed', disciplineId: null });
  });

  it('preserves existing selected attribution and does not overwrite it', () => {
    h.workOrders.data = one;
    const onChange = vi.fn();
    render(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo-preexisting', disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clears work order on project change to avoid stale project selection', () => {
    h.workOrders.data = one;
    const onChange = vi.fn();
    const { rerender } = render(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={onChange} preselectSingle />);
    rerender(<CostAttributionFields projectId="p2" value={{ workOrderId: 'wo1', disciplineId: null }} onChange={onChange} preselectSingle />);
    expect(onChange).toHaveBeenCalledWith({ workOrderId: null, disciplineId: null });
  });
});


it('shows the historical cancelled order without offering it as a new assignment', async () => {
  const onChange = vi.fn();
  render(<CostAttributionFields projectId="p1" value={{ workOrderId: 'wo3', disciplineId: 'd1' }} onChange={onChange} preselectSingle />);
  const picker = screen.getByRole('combobox', { name: 'Work order' });
  expect(picker).toHaveTextContent('WO-003 (cancelled)');
  await userEvent.click(picker);
  const replacement = await screen.findByRole('option', { name: /WO-001/ });
  expect(screen.queryByRole('option', { name: /WO-003/ })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  await userEvent.click(replacement);
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ workOrderId: 'wo1', disciplineId: 'd1' });
});
