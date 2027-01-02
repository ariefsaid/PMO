import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { formatTableMoney } from '@/src/lib/format';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { rollupProject, type CostAmountLine, type PvaWorkOrder } from '@/src/lib/workOrderPlanVsActual';

/** #2670 (AC-LCM-001, AC-LCM-019): the labour block appears only for priced labour; nothing new otherwise. */
vi.mock('@/src/hooks/useLabourCost', () => ({
  useLabourClasses: () => ({ data: [{ id: 'direct', code: 'direct', name: 'Direct', archivedAt: null }, { id: 'guard', code: 'guard', name: 'Guard', archivedAt: null }] }),
}));
import { PlanVsActualSection } from './PlanVsActualSection';
import { LabourByClass } from './LabourByClass';

const wo = (id: string): PvaWorkOrder => ({ id, woNumber: 'WO-1', title: 'T', status: 'Issued', currency: 'IDR', revenue: '1000000.00', revenueComplete: true });
let seq = 0;
const line = (extra: Partial<CostAmountLine>): CostAmountLine => ({
  source: 'vendor_bill', recordId: `r${++seq}`, projectId: 'p1', workOrderId: 'A', disciplineId: null, occurredOn: null,
  reference: null, currency: 'IDR', amount: '0.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null, ...extra,
});
const render1 = (lines: CostAmountLine[]) => {
  const workOrders = [wo('A')];
  const d = { workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines, plans: [], split: null, restricted: false }) };
  return render(<PlanVsActualSection workOrderId="A" query={{ data: d, isPending: false, isError: false, refetch: vi.fn() }} disciplines={[]} />);
};
beforeEach(() => { setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }); });

describe('labour cost by class on the work-order page', () => {
  it('keeps class, hours and cost together in phone cards', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      render(<LabourByClass testId="labour" currency="IDR" labour={[{ classId: 'direct', hours: 2, amount: '125000.00' }, { classId: null, hours: null, amount: '100.00' }]} />);
      expect(screen.getByTestId('labour-direct')).toHaveTextContent('Direct');
      expect(screen.getByTestId('labour-direct')).toHaveTextContent('Hours');
      expect(screen.getByTestId('labour-direct').textContent).toContain(formatTableMoney('125000.00', 'IDR'));
      expect(screen.getByTestId('labour-all')).toHaveTextContent('—');
    } finally { vi.unstubAllGlobals(); }
  });
  it('AC-LCM-019 shows each class with hours and cost, inside the direct cost', () => {
    render1([
      line({ source: 'timesheet_entry', labourClassId: 'direct', amount: '700000.00', quantity: 14, quantityUnit: 'hours', personId: 'u1' }),
      line({ source: 'timesheet_entry', labourClassId: 'guard', amount: '100000.00', quantity: 2, quantityUnit: 'hours', personId: 'u2' }),
    ]);
    const block = screen.getByTestId('wo-page-pva-labour');
    const direct = within(block).getByTestId('wo-page-pva-labour-direct');
    expect(within(direct).getByText('Direct')).toBeVisible();
    expect(direct.textContent).toContain('14');
    expect(direct.textContent).toContain(formatTableMoney('700000.00', 'IDR'));
    expect(within(block).getByTestId('wo-page-pva-labour-guard').textContent).toContain(formatTableMoney('100000.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toContain(formatTableMoney('800000.00', 'IDR'));
  });

  it('AC-LCM-001 shows no labour block when no line is priced (existing organisations)', () => {
    render1([line({ amount: '50.00' }), line({ source: 'timesheet_entry', amount: null, reason: 'no-rate', quantity: 8, quantityUnit: 'hours' })]);
    expect(screen.queryByTestId('wo-page-pva-labour')).toBeNull();
  });

  it('1933 a Project Manager\'s class-priced money shows as one line with no class and no hours, inside the direct cost', () => {
    render1([
      line({ source: 'timesheet_entry', recordId: null, labourClassId: 'direct', amount: '700000.00', quantity: 14, quantityUnit: 'hours' }),
      line({ source: 'attendance_day', recordId: null, amount: '440000.00', quantity: null, quantityUnit: 'hours' }),
      line({ source: 'headcount_day', recordId: null, amount: '960000.00', quantity: null, quantityUnit: 'hours' }),
    ]);
    const block = screen.getByTestId('wo-page-pva-labour');
    expect(within(block).getByTestId('wo-page-pva-labour-direct').textContent).toContain('14');
    const all = within(block).getByTestId('wo-page-pva-labour-all');
    expect(within(all).getByText('Crew and head count, all classes')).toBeVisible();
    expect(all.textContent).toContain('—');
    expect(all.textContent).toContain(formatTableMoney('1400000.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toContain(formatTableMoney('2100000.00', 'IDR'));
  });

  it('names a single group by what it holds: crew and head count as before, all labour once timesheets are in it', () => {
    const crew = line({ source: 'attendance_day', recordId: null, amount: '440000.00', quantityUnit: 'hours' });
    const view = render1([crew]);
    expect(screen.getByText('Crew and head count, all classes')).toBeVisible();
    view.unmount();
    render1([crew, line({ source: 'timesheet_entry', recordId: null, amount: '60000.00', quantityUnit: 'hours' })]);
    expect(screen.getByText('Labour, all classes')).toBeVisible();
    expect(screen.getByTestId('wo-page-pva-labour-all').textContent).toContain(formatTableMoney('500000.00', 'IDR'));
  });
});
