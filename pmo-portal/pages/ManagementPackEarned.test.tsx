import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { rollupProject, type CostAmountLine, type PvaWorkOrder } from '@/src/lib/workOrderPlanVsActual';

/** #2733 AC-EBR-012 — the pack shows earned, billed, gap and margin on both bases from the project tab's own roll-up. */
vi.unmock('@/pages/ManagementPackEarned'); // test/setup.ts stubs it for the pack suites
vi.unmock('@/src/hooks/useManagementPackEarned');
const h = vi.hoisted(() => ({ switchReads: 0, setting: { data: true } as Record<string, unknown>, read: {} as Record<string, unknown>, role: 'Finance' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => { h.switchReads += 1; return h.setting; } }));
vi.mock('@/src/hooks/useEarnedBilled', () => ({ usePackEarnedBilled: () => h.read }));
// #3356: the names come with the figures; the table reads no project list.
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => { throw new Error('the project list is not read'); } }));
vi.mock('@/src/auth/usePermission', async () => {
  const { can } = await import('@/src/auth/policy');
  return { usePermission: () => (action: never, entity: never) => can(action, entity, { realRole: h.role as never }) };
});

import ManagementPackEarned from './ManagementPackEarned';
import { useManagementPackEarned } from '@/src/hooks/useManagementPackEarned';

const wo: PvaWorkOrder = { id: 'A', woNumber: 'WO-1', title: 'Road', status: 'Issued', currency: 'USD', revenue: '60.00', revenueComplete: true };
const cost: CostAmountLine = {
  source: 'vendor_bill', recordId: 'r1', projectId: 'p1', workOrderId: 'A', disciplineId: null, occurredOn: null, reference: null,
  currency: 'USD', amount: '70.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null,
};
const row = (extra: Record<string, unknown> = {}) =>
  ({ projectId: 'p1', currency: 'USD', earned: '100.00', unratedLines: 0, workOrders: 1, workOrdersWithoutProgress: 0, ...extra });

function setData(rows: Array<{ projectId: string }>) {
  const rollup = rollupProject({ workOrders: [wo], lines: [cost], plans: [], split: null, restricted: false,
    projectRevenue: [{ currency: 'USD', work_revenue: '60.00', missing_work: 0 }] });
  h.read = { isPending: false, isError: false, refetch: vi.fn(), data: { rows, names: { p1: 'Harbour' },
    rollups: Object.fromEntries(rows.map((r) => [r.projectId, { workOrders: [wo], plans: [], split: null, rollup }])) } };
}
beforeEach(() => { h.setting = { data: true }; h.role = 'Finance'; });

describe('ManagementPackEarned', () => {
  it('AC-EBR-012 shows earned, billed, gap and margin on each basis per project, equal to the tab', () => {
    setData([row()]);
    render(<ManagementPackEarned />);
    expect(screen.getByText('Harbour')).toBeInTheDocument();
    expect(screen.getByTestId('pack-earned-row-p1-USD-earned').textContent).toMatch(/100/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-billed').textContent).toMatch(/60/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-gap').textContent).toMatch(/40/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-marginEarned').textContent).toMatch(/30/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-marginBilled').textContent).toMatch(/^Loss of .*10/);
  });

  it('says that the cost includes labour only while labour counts', () => {
    setData([row()]);
    const view = render(<ManagementPackEarned />);
    expect(screen.queryByTestId('labour-included')).toBeNull();
    view.unmount();
    (h.read.data as { rollups: Record<string, Record<string, unknown>> }).rollups.p1.labour = { from: '2026-10-01', amount: '40.00', hours: '4', unpriced_hours: '0', unknown: false };
    render(<ManagementPackEarned />);
    expect(screen.getByTestId('labour-included').textContent).toBe('Cost includes labour, hours times rate.');
  });

  it('AC-EBR-004 a project with work orders lacking progress reads incomplete in words', () => {
    setData([row({ workOrders: 2, workOrdersWithoutProgress: 1 })]);
    render(<ManagementPackEarned />);
    expect(screen.getByTestId('pack-earned-row-p1-USD-earned').textContent).toMatch(/^Incomplete/);
  });

  it('AC-EBR-001 renders nothing while the setting is off or the role cannot read work-order money', () => {
    setData([row()]);
    h.setting = { data: false };
    expect(render(<ManagementPackEarned />).container.textContent).toBe('');
    h.setting = { data: true }; h.role = 'Engineer';
    expect(render(<ManagementPackEarned />).container.textContent).toBe('');
  });
});

it('AC-Q9-013: a shared pack error offers one retry', () => {
  setData([row()]);
  const retry = vi.fn();
  h.read = { isPending: false, isError: true, refetch: retry };
  render(<ManagementPackEarned />);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('pack-earned-row-p1-USD-earned')).not.toBeInTheDocument();
});

it('a project whose sources failed is not available beside a project that answered', () => {
  setData([row(), row({ projectId: 'p2' })]);
  (h.read.data as { rollups: Record<string, unknown> }).rollups.p2 = new Error('unavailable');
  render(<ManagementPackEarned />);
  expect(screen.getByTestId('pack-earned-row-p2-USD-earned').textContent).toBe('Not available');
  expect(screen.getByTestId('pack-earned-row-p1-USD-earned').textContent).toMatch(/100/);
});

describe('useManagementPackEarned (the reads, started by the page beside the pack)', () => {
  it('asks for nothing while the setting is off or the role cannot read work-order money, and gives the rows when on', () => {
    const Probe = () => { const r = useManagementPackEarned(); return <i data-testid="probe">{String(r.on)}:{r.rows.map((x) => x.projectId).join(',')}</i>; };
    setData([row(), row({ projectId: 'p2' })]);
    expect(render(<Probe />).getByTestId('probe').textContent).toBe('true:p1,p2');
    h.setting = { data: false };
    expect(render(<Probe />).getAllByTestId('probe')[1].textContent).toMatch(/^false:/);
    h.setting = { data: true }; h.role = 'Engineer';
    expect(render(<Probe />).getAllByTestId('probe')[2].textContent).toMatch(/^false:/);
  });
});

it('reads nothing with the first render; reads and shows the section once it comes near', () => {
  let fire: ((entries: Array<{ isIntersecting: boolean }>) => void) | undefined;
  class StubObserver { constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) { fire = cb; } observe() {} disconnect() {} }
  vi.stubGlobal('IntersectionObserver', StubObserver);
  try {
    setData([row()]);
    h.switchReads = 0;
    render(<ManagementPackEarned />);
    expect(h.switchReads).toBe(0);
    expect(screen.queryByTestId('pack-earned')).not.toBeInTheDocument();
    act(() => fire?.([{ isIntersecting: true }]));
    expect(h.switchReads).toBeGreaterThan(0);
    expect(screen.getByTestId('pack-earned')).toBeInTheDocument();
  } finally {
    vi.unstubAllGlobals();
  }
});
