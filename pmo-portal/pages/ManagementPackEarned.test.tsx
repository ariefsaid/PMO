import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { rollupProject, type CostAmountLine, type PvaWorkOrder } from '@/src/lib/workOrderPlanVsActual';

/** #2733 AC-EBR-012 — the pack shows earned, billed, gap and margin on both bases from the project tab's own roll-up. */
vi.unmock('@/pages/ManagementPackEarned'); // test/setup.ts stubs it for the pack suites
vi.unmock('@/src/hooks/useManagementPackEarned');
const h = vi.hoisted(() => ({ switchReads: 0, setting: { data: true } as Record<string, unknown>, earned: {} as Record<string, unknown>, roll: [] as unknown[], role: 'Finance' }));
vi.mock('@/src/hooks/useOrgSwitch', () => ({ useOrgSwitch: () => { h.switchReads += 1; return h.setting; } }));
vi.mock('@/src/hooks/useEarnedBilled', () => ({ usePackEarned: () => h.earned, usePackRollups: () => h.roll }));
// The names come from the light picker read; the full project list is not read for this table.
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [{ id: 'p1', name: 'Harbour' }] }) }));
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

function setData(rows: unknown[]) {
  const rollup = rollupProject({ workOrders: [wo], lines: [cost], plans: [], split: null, restricted: false,
    projectRevenue: [{ currency: 'USD', work_revenue: '60.00', missing_work: 0 }] });
  h.earned = { isPending: false, isError: false, refetch: vi.fn(), data: rows };
  h.roll = rows.map(() => ({ isPending: false, isError: false, data: { workOrders: [wo], plans: [], split: null, rollup } }));
}
beforeEach(() => { h.setting = { data: true }; h.role = 'Finance'; });

describe('ManagementPackEarned', () => {
  it('AC-EBR-012 shows earned, billed, gap and margin on each basis per project, equal to the tab', () => {
    setData([row()]);
    render(<ManagementPackEarned />);
    expect(screen.getByTestId('pack-earned-row-p1-USD-earned').textContent).toMatch(/100/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-billed').textContent).toMatch(/60/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-gap').textContent).toMatch(/40/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-marginEarned').textContent).toMatch(/30/);
    expect(screen.getByTestId('pack-earned-row-p1-USD-marginBilled').textContent).toMatch(/^Loss of .*10/);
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
  h.roll = [{ isBatchError: true, isError: true, refetch: retry }];
  render(<ManagementPackEarned />);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(retry).toHaveBeenCalledOnce();
  expect(screen.queryByTestId('pack-earned-row-p1-USD-earned')).not.toBeInTheDocument();
});

describe('useManagementPackEarned (the reads, started by the page beside the pack)', () => {
  it('asks for nothing while the setting is off or the role cannot read work-order money, and chains switch, earned, roll-ups when on', () => {
    const Probe = () => { const r = useManagementPackEarned(); return <i data-testid="probe">{String(r.on)}:{r.projectIds.join(',')}</i>; };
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
