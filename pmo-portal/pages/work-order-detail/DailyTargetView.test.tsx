import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import idRp from '../../public/locales/id/workOrderRevenuePlan.json';
import enRp from '../../public/locales/en/workOrderRevenuePlan.json';
import { formatTableMoney } from '@/src/lib/format';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import type { DailyTarget, DailyTargetDay } from '@/src/lib/dailyTarget';
import { buildCostView } from '@/src/lib/workOrderCostView';
import type { CostSource, WorkOrderCostLine } from '@/src/lib/db/workOrderCosts';
import { DailyTargetView } from './DailyTargetView';
import { PlanFiguresProvider } from './PlanFiguresProvider';
import { PlanFiguresStrip } from './PlanFiguresStrip';

const state = vi.hoisted(() => ({ query: {} as Record<string, unknown>, asked: [] as unknown[] }));
vi.mock('@/src/hooks/useWorkOrderDailyTarget', () => ({
  useWorkOrderDailyTarget: (...args: unknown[]) => { state.asked.push(args); return state.query; },
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-03' }));
vi.mock('recharts', async () => {
  const actual = await vi.importActual<typeof import('recharts')>('recharts');
  return { ...actual, BarChart: ({ data }: { data: { date: string }[] }) => <div data-testid="chart-visible-days">{data.map((d) => d.date).join(',')}</div>, ResponsiveContainer: ({ children }: { children: React.ReactNode }) => <div>{children}</div> };
});

const day = (extra: Partial<DailyTargetDay>): DailyTargetDay => ({ date: '2026-12-01', working: true, listed: false, nonWorkingLabel: null, hasTarget: true, target: '100.00', actual: '80.00', gap: '-20.00', pendingReports: 0, ...extra });
const target = (extra: Partial<DailyTarget> = {}): DailyTarget => ({
  workOrderId: 'w', currency: 'IDR', asOf: '2026-12-03', month: '2026-12-01', hasTarget: true, monthTarget: '230.00', mtdTarget: '200.00', mtdActual: '80.00', mtdGap: '-120.00',
  elapsedWorkingDays: 3, remainingWorkingDays: 19, projection: '613.33', projectedGap: '383.33',
  days: [day({}), day({ date: '2026-12-02', actual: '0.00', gap: '-100.00', pendingReports: 1 }), day({ date: '2026-12-25', working: false, listed: true, nonWorkingLabel: 'Holiday', target: '30.00', actual: '0.00', gap: '-30.00' })], ...extra,
});
const ok = (d: DailyTarget | null) => ({ data: d, isPending: false, isError: false, error: null, refetch: vi.fn() });
// Read-only money shows whole units through the shared table formatter.
const money = (v: string) => formatTableMoney(v, 'IDR');

beforeEach(() => { setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }); state.asked = []; });

describe('DailyTargetView (#2672)', () => {
  it('keeps daily figures and month navigation available on a phone', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    try {
      state.query = ok(target({ days: [day({})] }));
      render(<DailyTargetView workOrderId="w" />);
      const row = screen.getByTestId('wo-daily-row-2026-12-01');
      expect(row.tagName).toBe('LI');
      expect(row.textContent).toContain('Target');
      expect(row.textContent).toContain(money('80.00'));
      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
      expect(state.asked.at(-1)).toEqual(['w', '2026-11-30']);
    } finally { vi.unstubAllGlobals(); }
  });
  it('keeps a lone late-month target visible as a row instead of a clipped empty chart', () => {
    state.query = ok(target({ days: Array.from({ length: 31 }, (_, i) => day({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, hasTarget: i === 26, target: i === 26 ? '100.00' : '0.00', actual: '0.00', gap: i === 26 ? '-100.00' : '0.00' })) }));
    render(<DailyTargetView workOrderId="w" monthOnly />);
    expect(screen.queryByTestId('wo-daily-chart')).toBeNull();
    expect(screen.getByTestId('wo-daily-row-2026-12-27').textContent).toContain(money('100.00'));
    expect(screen.getByRole('region', { name: /^Daily target/  })).toContainElement(screen.getByTestId('wo-daily-row-2026-12-27'));
  });
  it('the chart visible range includes the full period and late-month targets', () => {
    state.query = ok(target({ days: Array.from({ length: 31 }, (_, i) => day({ date: `2026-12-${String(i + 1).padStart(2, '0')}`, working: i % 7 !== 0, hasTarget: [0, 14, 26].includes(i), target: [0, 14, 26].includes(i) ? '100.00' : '0.00', actual: '0.00' })) }));
    render(<DailyTargetView workOrderId="w" monthOnly />);
    expect(screen.getByTestId('chart-visible-days').textContent?.split(',')).toEqual(Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0')));
    expect(screen.getByTestId('wo-daily-row-2026-12-27')).toBeVisible();
  });
  it('AC-WDT-014 keeps target to date available in the work-order month view for comparison with the project', () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" monthOnly />);
    expect(screen.getByTestId('wo-daily-mtd-target').textContent).toBe(money('200.00'));
  });
  it('names both daily targets and explains their month basis', () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" monthOnly />);
    expect(screen.getByText('Daily target to date')).toBeVisible();
    expect(screen.getByText('This month, daily targets summed')).toBeVisible();
    expect(screen.getByText('Daily target this month')).toBeVisible();
    expect(screen.getByText('Daily targets in Dec 2026')).toBeVisible();
  });
  it('names a previously selected month rather than calling it this month', async () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" monthOnly />);
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(screen.getByText('Daily target in Nov 2026')).toBeVisible();
    expect(screen.getByText('Nov 2026, daily targets summed')).toBeVisible();
  });
  it('keeps named targets and the empty explanation when no target is recorded', () => {
    state.query = ok(target({ hasTarget: false, days: [], monthTarget: '0.00', mtdTarget: '0.00' }));
    render(<DailyTargetView workOrderId="w" monthOnly />);
    expect(screen.getByTestId('wo-daily-empty')).toBeVisible();
    expect(screen.getByTestId('wo-daily-mtd-target')).toHaveTextContent('No target entered');
    expect(screen.getByTestId('wo-daily-month-target')).toHaveTextContent('No target entered');
  });
  it('shows target to date, actual to date, the gap in words and the projection', () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-mtd-target').textContent).toBe(money('200.00'));
    expect(screen.getByTestId('wo-daily-mtd-actual').textContent).toBe(money('80.00'));
    expect(screen.getByTestId('wo-daily-row-2026-12-01').textContent).toContain(money('20.00') + ' behind target');
    expect(screen.getByTestId('wo-daily-mtd-gap').textContent).toBe(`${money('120.00')} behind target`);
    expect(screen.getByTestId('wo-daily-projection').textContent).toBe(money('613.33'));
    expect(screen.getByTestId('wo-daily-projected-gap').textContent).toContain('ahead of target');
  });
  it('explains an ahead or on-target daily gap in words', () => {
    state.query = ok(target({ days: [day({ gap: '20.00' }), day({ date: '2026-12-02', gap: '0.00' })] }));
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-row-2026-12-01').textContent).toContain(money('20.00') + ' ahead of target');
    expect(screen.getByTestId('wo-daily-row-2026-12-02').textContent).toContain('On target');
  });
  it('AC-WDT-007 a null projection reads "not enough working days", never 0', () => {
    state.query = ok(target({ projection: null, projectedGap: null }));
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-projection').textContent).toBe('Not enough working days yet');
    expect(screen.queryByTestId('wo-daily-projected-gap')).toBeNull();
  });
  it('AC-WDT-006 names reports not yet validated apart from actual', () => {
    // A day with validated revenue and one more report waiting (a day with only waiting reports reads "Waiting for validation", #3133).
    state.query = ok(target({ days: [day({}), day({ date: '2026-12-02', actual: '30.00', gap: '-70.00', pendingReports: 1 })] }));
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-pending')).toBeTruthy();
    expect(screen.getByTestId('wo-daily-row-2026-12-02').textContent).toContain('1 not yet validated');
  });
  it('#3133 a day whose only revenue waits for validation reads as waiting, never as 0 or a gap of the whole target', () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" />);
    const row = screen.getByTestId('wo-daily-row-2026-12-02');
    expect(row.textContent).toContain('Waiting for validation');
    expect(row.textContent).not.toMatch(/behind/i);
  });
  it('AC-WDT-008 a month with no target says "No target entered", not a zero gap', () => {
    state.query = ok(target({ hasTarget: false, mtdTarget: '0.00', mtdGap: '80.00', monthTarget: '0.00', days: [day({ hasTarget: false, target: '0.00', gap: '80.00' })] }));
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-mtd-target').textContent).toBe('No target entered');
    expect(screen.getByTestId('wo-daily-mtd-gap').textContent).toBe('No target entered');
  });
  it('#1126 a month with no target and no actual says so once and offers the one fix, with no chart and no rows of zeros', async () => {
    state.query = ok(target({ hasTarget: false, mtdTarget: '0.00', mtdActual: '0.00', mtdGap: '0.00', monthTarget: '0.00', projection: null, projectedGap: null,
      days: [day({ hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' }), day({ date: '2026-12-02', hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' })] }));
    render(<DailyTargetView workOrderId="w" plan={{ woLabel: 'WO-1' }} />);
    expect(screen.getByTestId('wo-daily-empty').textContent).toContain('No target and no actual in Dec 2026');
    expect(screen.queryByTestId('wo-daily-chart')).toBeNull();
    expect(screen.queryByTestId('wo-daily-table')).toBeNull();
    expect(screen.getByRole('button', { name: 'Enter plan' })).toBeTruthy();
  });
  it('#1126 the empty month offers no entry to a reader who may not plan', () => {
    state.query = ok(target({ hasTarget: false, mtdActual: '0.00', days: [day({ hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' })] }));
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-empty')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Enter plan' })).toBeNull();
  });
  it('#1126 month summary and daily evidence share one section; quiet days get a count instead of zero rows', () => {
    state.query = ok(target({ days: [day({}), day({ date: '2026-12-02', hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' }), day({ date: '2026-12-03', hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' })] }));
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByRole('region', { name: /^Daily target/  })).toContainElement(screen.getByTestId('wo-daily-mtd-target'));
    expect(screen.getByRole('region', { name: /^Daily target/  })).toContainElement(screen.getByTestId('wo-daily-row-2026-12-01'));
    expect(screen.queryByTestId('wo-daily-row-2026-12-02')).toBeNull();
    expect(screen.getByTestId('wo-daily-quiet').textContent).toBe('2 days with nothing on them');
  });
  it('AC-WDT-009 a refused caller sees "restricted", never a zero', () => {
    state.query = { data: undefined, isPending: false, isError: true, error: { code: '42501' }, refetch: vi.fn() };
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByText('The revenue plan is restricted for your role.')).toBeTruthy();
    expect(screen.queryByTestId('wo-daily-mtd-actual')).toBeNull();
  });
  it('AC-WDT-012 a target on a listed date carries a non-working marker and its amount', () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-daily-nonworking-2026-12-25').textContent).toBe('Non-working day: Holiday');
    expect(screen.getByTestId('wo-daily-row-2026-12-25').textContent).toContain(money('30.00') as string);
  });
  it('browses months: the current month asks for today (null), the previous month for its last day', async () => {
    state.query = ok(target());
    render(<DailyTargetView workOrderId="w" />);
    expect(state.asked.at(-1)).toEqual(['w', null]);
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(state.asked.at(-1)).toEqual(['w', '2026-11-30']);
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    await userEvent.click(screen.getByRole('button', { name: 'Next month' }));
    expect(state.asked.at(-1)).toEqual(['w', '2027-01-01']);
  });
  it('shows loading and error states', () => {
    state.query = { data: undefined, isPending: true, isError: false, error: null, refetch: vi.fn() };
    const { unmount } = render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByTestId('wo-page-daily-target')).toBeTruthy();
    unmount();
    state.query = { data: undefined, isPending: false, isError: true, error: { code: 'XX' }, refetch: vi.fn() };
    render(<DailyTargetView workOrderId="w" />);
    expect(screen.getByText('The daily target could not be loaded.')).toBeTruthy();
  });
  it('AC-WDT-013 renders Bahasa Indonesia strings', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    const i18n = createInstance();
    void i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'workOrderRevenuePlan', ns: ['workOrderRevenuePlan'], initImmediate: false, interpolation: { escapeValue: false },
      resources: { id: { workOrderRevenuePlan: idRp }, en: { workOrderRevenuePlan: enRp } }, react: { useSuspense: false } });
    state.query = ok(target());
    render(<I18nextProvider i18n={i18n}><DailyTargetView workOrderId="w" /></I18nextProvider>);
    expect(screen.getAllByText('Target harian s.d. kini').length).toBeGreaterThan(0);
    expect(screen.getByTestId('wo-daily-mtd-gap').textContent).toMatch(/di bawah target/);
    expect(screen.getByTestId('wo-daily-row-2026-12-01').textContent).toContain(idRp.daily.behind.replace('{{amount}}', money('20.00')!));
    expect(screen.getByTestId('wo-daily-nonworking-2026-12-25').textContent).toBe('Hari tidak kerja: Holiday');
  });
  it('AC-WDT-013 every English key has an Indonesian translation', () => {
    const keys = (o: Record<string, unknown>, p = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v !== null ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(idRp).sort()).toEqual(keys(enRp).sort());
  });

  describe('#3873 the day in one line', () => {
    const quietDay = { hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' };
    const today = (extra: Partial<DailyTargetDay>) => { state.query = ok(target({ days: [day({}), day({ date: '2026-12-03', ...extra })] })); };
    const line = () => screen.getByTestId('wo-daily-today');
    it('says target, actual and gap in words for the organisation\'s today', () => {
      today({ target: '100.00', actual: '70.00', gap: '-30.00' });
      render(<DailyTargetView workOrderId="w" />);
      expect(line().textContent).toContain(`Target ${money('100.00')}`);
      expect(line().textContent).toContain(`Actual ${money('70.00')}`);
      expect(line().textContent).toContain(`${money('30.00')} behind target`);
      expect(line().textContent).toMatch(/^Today, /);
    });
    it('says there is no target today and offers the plan only to a person who may enter one', async () => {
      today(quietDay);
      const view = render(<DailyTargetView workOrderId="w" />);
      expect(line()).toHaveTextContent('No target for today');
      expect(line()).not.toHaveTextContent('Actual');
      expect(within(line()).queryByRole('button')).toBeNull();
      view.unmount();
      render(<DailyTargetView workOrderId="w" plan={{ woLabel: 'WO-1' }} />);
      expect(within(line()).getByRole('button', { name: 'Enter plan' })).toBeVisible();
    });
    it('keeps the line in a month with nothing on it', () => {
      state.query = ok(target({ hasTarget: false, days: [day({ date: '2026-12-03', ...quietDay })] }));
      render(<DailyTargetView workOrderId="w" />);
      expect(screen.getByTestId('wo-daily-empty')).toBeVisible();
      expect(line()).toHaveTextContent('No target for today');
    });
    it('shows the closure label in place of the gap on a non-working day', () => {
      today({ working: false, listed: true, nonWorkingLabel: 'Holiday', gap: '-20.00' });
      render(<DailyTargetView workOrderId="w" />);
      expect(line()).toHaveTextContent('Non-working day: Holiday');
      expect(line().textContent).toContain(`Target ${money('100.00')}`);
      expect(line()).not.toHaveTextContent(/behind target/);
    });
    it('shows that the report waits in place of the actual, with no gap', () => {
      today({ actual: '0.00', gap: '-100.00', pendingReports: 1 });
      render(<DailyTargetView workOrderId="w" />);
      expect(line()).toHaveTextContent('Waiting for validation');
      expect(line()).not.toHaveTextContent(/behind target/);
    });
    it('is hidden while another month is shown', async () => {
      today({});
      render(<DailyTargetView workOrderId="w" />);
      expect(line()).toBeVisible();
      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
      expect(screen.queryByTestId('wo-daily-today')).toBeNull();
    });
    it('sits in the plan and targets strip on the work order page, once', async () => {
      today({});
      render(<PlanFiguresProvider><PlanFiguresStrip /><DailyTargetView workOrderId="w" monthOnly /></PlanFiguresProvider>);
      expect(within(await screen.findByTestId('wo-plan-figures')).getByTestId('wo-daily-today')).toBeVisible();
      expect(within(screen.getByTestId('wo-page-daily-target')).queryByTestId('wo-daily-today')).toBeNull();
      await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
      expect(screen.queryByTestId('wo-daily-today')).toBeNull();
    });
    it('the Gap cell of a day with actual and no target reads "No target"; the other cells keep their words', () => {
      state.query = ok(target({ days: [
        day({}),
        day({ date: '2026-12-02', hasTarget: false, target: '0.00', actual: '40.00', gap: '40.00' }),
        day({ date: '2026-12-04', hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00', pendingReports: 1 }),
        day({ date: '2026-12-25', working: false, listed: true, nonWorkingLabel: 'Holiday', ...quietDay }),
      ] }));
      render(<DailyTargetView workOrderId="w" />);
      const cells = (date: string) => within(screen.getByTestId(`wo-daily-row-${date}`)).getAllByRole('cell').map((c) => c.textContent);
      expect(cells('2026-12-01')[2]).toBe(`${money('20.00')} behind target`);
      expect(cells('2026-12-02')).toEqual(['—', money('40.00'), 'No target']);
      expect(cells('2026-12-04')).toEqual(['—', 'Waiting for validation', '—']);
      expect(cells('2026-12-25')[2]).toBe('—');
    });
  });

  describe('#1126 cost beside revenue per day', () => {
    const line = (source: CostSource, id: string, occurredOn: string | null): WorkOrderCostLine => ({ source, recordId: id, projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn, reference: id, quantity: null, quantityUnit: null });
    const idr = (amount: number) => ({ amount, currency: 'IDR' });
    const groups = buildCostView(
      [line('equipment_usage', 'e1', '2026-12-01'), line('stock_document', 's1', '2026-12-01'), line('expense_claim', 'c1', '2026-12-02'), line('equipment_usage', 'e2', null), line('stock_document', 's2', '2026-11-30')],
      { equipment_usage: { e1: idr(30), e2: idr(5.5) }, stock_document: { s1: idr(20), s2: idr(99) }, expense_claim: { c1: idr(7) } },
    );
    it('shows each day\'s cost by kind, its total and revenue less cost, from the cost list\'s own figures', () => {
      state.query = ok(target());
      render(<DailyTargetView workOrderId="w" costGroups={groups} />);
      expect(screen.getByTestId('wo-daily-cost-equipment-2026-12-01').textContent).toBe(money('30.00'));
      expect(screen.getByTestId('wo-daily-cost-material-2026-12-01').textContent).toBe(money('20.00'));
      expect(screen.getByTestId('wo-daily-cost-total-2026-12-01').textContent).toBe(money('50.00'));
      expect(screen.getByTestId('wo-daily-cost-net-2026-12-01').textContent).toBe(money('30.00'));
      expect(screen.getByTestId('wo-daily-cost-net-2026-12-02').textContent).toBe(money('-7.00'));
      expect(screen.queryByTestId('wo-daily-cost-total-2026-11-30')).toBeNull();
      expect(screen.queryByText('Labour')).toBeNull();
      // Beside the revenue of the same row, not in a second table.
      expect(screen.getByTestId('wo-daily-row-2026-12-01').contains(screen.getByTestId('wo-daily-cost-net-2026-12-01'))).toBe(true);
    });
    it('a day with cost stays on the table even when it is a non-working day with no revenue', () => {
      state.query = ok(target({ days: [day({ date: '2026-12-06', working: false, hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' })] }));
      render(<DailyTargetView workOrderId="w" costGroups={buildCostView([line('expense_claim', 'c9', '2026-12-06')], { expense_claim: { c9: idr(12) } })} />);
      expect(screen.getByTestId('wo-daily-cost-net-2026-12-06').textContent).toBe(money('-12.00'));
    });
    it('a cost with no day is named apart and spread over no day', () => {
      state.query = ok(target());
      render(<DailyTargetView workOrderId="w" costGroups={groups} />);
      expect(screen.getByTestId('wo-daily-cost-undated').textContent).toBe(`Not dated to a day: ${money('5.50')}`);
    });
    it('a caller who cannot read any cost amount sees revenue and target only', () => {
      state.query = ok(target());
      render(<DailyTargetView workOrderId="w" costGroups={buildCostView(groups.flatMap((g) => g.lines), { equipment_usage: null, stock_document: null, expense_claim: null })} />);
      expect(screen.queryByTestId('wo-daily-cost-total-2026-12-01')).toBeNull();
      expect(screen.queryByTestId('wo-daily-cost-undated')).toBeNull();
      expect(screen.getByTestId('wo-daily-table')).toBeTruthy();
    });
    it('a day whose only cost cannot be read here gets no row of dashes; the days are counted apart', () => {
      state.query = ok(target({ days: [day({}), day({ date: '2026-12-04', hasTarget: false, target: '0.00', actual: '0.00', gap: '0.00' })] }));
      render(<DailyTargetView workOrderId="w" costGroups={buildCostView([line('stock_document', 's1', '2026-12-01'), line('equipment_usage', 'e4', '2026-12-04')],
        { stock_document: { s1: idr(20) }, equipment_usage: { e4: { amount: 9, currency: 'USD' } } })} />);
      expect(screen.queryByTestId('wo-daily-row-2026-12-04')).toBeNull();
      expect(screen.getByTestId('wo-daily-cost-unreadable').textContent).toBe('1 day has cost in another currency or not shown to you');
      expect(screen.getByTestId('wo-daily-cost-total-2026-12-01').textContent).toBe(money('20.00'));
    });
    it('without cost groups the view is unchanged', () => {
      state.query = ok(target());
      render(<DailyTargetView workOrderId="w" />);
      expect(screen.queryByTestId('wo-daily-cost-total-2026-12-01')).toBeNull();
    });
  });
});
