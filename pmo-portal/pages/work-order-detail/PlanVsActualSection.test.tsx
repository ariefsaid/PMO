import React from 'react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import idPva from '../../public/locales/id/workOrderPva.json';
import idCommon from '../../public/locales/id/common.json';
import enPva from '../../public/locales/en/workOrderPva.json';
import { formatDay, formatTableMoney } from '@/src/lib/format';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { rollupProject, UNCLASSIFIED_CATEGORY_ID, type CostAmountLine, type PvaWorkOrder, type PlanLine, type WorkOrderCategoryGrouping } from '@/src/lib/workOrderPlanVsActual';
import { PlanVsActualSection, CategoryBreakdown } from './PlanVsActualSection';

const viewport = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => viewport.desktop }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' } }) }));

/** #2570 — the work-order page's plan-vs-actual panel: loading / error / restricted / empty / data (FR-WPVA-040, FR-WPVA-041). */
const wo = (id: string, n: string, extra: Partial<PvaWorkOrder> = {}): PvaWorkOrder =>
  ({ id, woNumber: n, title: `T ${n}`, status: 'Issued', currency: 'IDR', revenue: '1000.00', revenueComplete: true, ...extra });
let seq = 0;
const line = (extra: Partial<CostAmountLine>): CostAmountLine => ({
  source: 'vendor_bill', recordId: `r${++seq}`, projectId: 'p1', workOrderId: null, disciplineId: null, occurredOn: null,
  reference: null, currency: 'IDR', amount: '0.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null, ...extra,
});
function data(workOrders: PvaWorkOrder[], lines: CostAmountLine[], plans: PlanLine[] = [], restricted = false) {
  return { workOrders, plans, split: null, rollup: rollupProject({ workOrders, lines, plans, split: null, restricted }) };
}
const ok = (d: ReturnType<typeof data>) => ({ data: d, isPending: false, isError: false, refetch: vi.fn() });
const discs = [{ id: 'civ', code: 'CIV', name: 'Civil' }] as never;

beforeEach(() => { viewport.desktop = true; setActiveLocale({ locale: 'en', numberLocale: 'en-US', timezone: 'UTC' }); });

describe('PlanVsActualSection', () => {
  it('AC-WPVA-016 shows this work order\'s planned and actual cost, shared share, revenue and both margins', () => {
    const d = data(
      [wo('A', 'WO-1'), wo('B', 'WO-2', { revenue: '500.00' })],
      [line({ workOrderId: 'A', amount: '600.00', disciplineId: 'civ' }), line({ workOrderId: 'B', amount: '400.00' }), line({ amount: '100.00' })],
      [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '550.00', note: null }],
    );
    render(<PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={discs} />);
    // Read-only table money in whole units (docs/ux/screen-rules.md), the same as the project tab's row.
    expect(screen.getByTestId('wo-page-pva-plan-direct').textContent).toBe(formatTableMoney('550.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toBe(formatTableMoney('600.00', 'IDR'));
    const direct = screen.getByTestId('wo-page-pva-direct').closest('tr') as HTMLElement;
    const over = within(direct).getByText(/^Over plan by/);
    expect(over.textContent).toBe('Over plan by ' + formatTableMoney('50.00', 'IDR'));
    // The total row stays plain: only the single worst category row takes the danger tone.
    expect(over.className).not.toContain('text-destructive');
    expect(screen.getByTestId('wo-page-pva-allocated').textContent).toBe(formatTableMoney('60.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-revenue').textContent).toContain(formatTableMoney('1000.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct-margin').textContent).toContain(formatTableMoney('400.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-result').textContent).toContain(formatTableMoney('340.00', 'IDR'));
    const civ = screen.getByTestId('wo-page-pva-discipline-civ');
    expect(within(civ).getByText('Civil')).toBeTruthy();
    expect(civ.textContent).toContain(formatTableMoney('600.00', 'IDR'));
    // the other work order's figures are not shown
    expect(screen.queryByText(/WO-2/)).toBeNull();
  });
  it('shows Bahasa Indonesia labels and Indonesian-formatted money', () => {
    setActiveLocale({ locale: 'id', numberLocale: 'id-ID', timezone: 'UTC' });
    const i18n = createInstance();
    void i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initAsync: false, interpolation: { escapeValue: false },
      resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><PlanVsActualSection workOrderId="A" query={ok(data([wo('A', 'WO-1')], [line({ workOrderId: 'A', amount: '1500000.00' })]))} disciplines={discs} /></I18nextProvider>);
    expect(screen.getAllByText('Total biaya langsung').length).toBeGreaterThan(0);
    expect(screen.getByRole('columnheader', { name: 'Selisih' })).toBeInTheDocument();
    expect(screen.getAllByText('Biaya bersama').length).toBeGreaterThan(0);
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toMatch(/1\.500\.000/);
  });
  describe('labour before the start date', () => {
    const labour = { from: '2026-10-01', amount: '400.00', hours: '8', unpriced_hours: '0', unknown: false };
    const hours = (workOrderId: string, amount: string | null, quantity: number, beforeStart = false) => line({ source: 'timesheet_entry', workOrderId, amount, quantity, quantityUnit: 'hours', personId: 'u1',
      currency: amount === null ? null : 'IDR', reason: amount === null ? 'no-rate' : 'counted', labourClassId: amount === null ? null : 'k', ...(beforeStart ? { beforeStart } : {}) });
    const show = (lines: CostAmountLine[]) => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><PlanVsActualSection workOrderId="A" query={ok({ ...data([wo('A', 'WO-1'), wo('B', 'WO-2')], lines), labour } as never)} disciplines={discs} /></QueryClientProvider></MemoryRouter>);

    it('stands under the category table with its own hours and amount, and the cost does not change', () => {
      show([hours('A', '400.00', 8), hours('A', '300.00', 6, true)]);
      const row = screen.getByTestId('wo-page-pva-earlier-labour-title').closest('tr') as HTMLElement;
      expect(row.textContent).toContain(`Labour before ${formatDay('2026-10-01')}`);
      expect(row.textContent).toContain(formatTableMoney('300.00', 'IDR'));
      expect(screen.getByTestId('wo-page-pva-earlier-labour').textContent).toBe('6 hours. Not counted in project cost.');
      expect(screen.getByTestId('wo-page-pva-direct').textContent).toBe(formatTableMoney('400.00', 'IDR'));
      expect(screen.getByText(/It includes the labour before the start date/)).toBeInTheDocument();
    });
    it('says Unknown and names the hours when one earlier hour has no rate', () => {
      show([hours('A', '300.00', 270, true), hours('A', null, 40, true)]);
      expect(screen.getByTestId('wo-page-pva-earlier-labour-amount').textContent).toBe('Unknown');
      expect(screen.getByTestId('wo-page-pva-earlier-labour').textContent).toContain('310 hours, 40 hours without a rate. Not counted in project cost.');
    });
    it('draws no line on a work order with no earlier hours', () => {
      show([hours('A', '400.00', 8), hours('B', '300.00', 6, true)]);
      expect(screen.queryByTestId('wo-page-pva-earlier-labour')).toBeNull();
    });
    it('on a phone is a heading with the amount, and one sentence, outside the category list', () => {
      viewport.desktop = false;
      show([hours('A', '400.00', 8), hours('A', '300.00', 6, true)]);
      const block = screen.getByTestId('wo-page-pva-earlier-labour');
      expect(block.textContent).toBe(`Labour before ${formatDay('2026-10-01')}${formatTableMoney('300.00', 'IDR')}6 hours. Not counted in project cost.`);
      expect(screen.getByTestId('wo-page-pva-categories').contains(block)).toBe(false);
    });
  });

  it('shows a loading state', () => {
    render(<PlanVsActualSection workOrderId="A" query={{ isPending: true, isError: false, refetch: vi.fn() }} disciplines={[]} />);
    expect(screen.getByText('Cost by category')).toBeTruthy();
    expect(screen.queryByTestId('wo-page-pva-direct')).toBeNull();
  });
  it('shows an error with a retry that refetches', () => {
    const refetch = vi.fn();
    render(<PlanVsActualSection workOrderId="A" query={{ isPending: false, isError: true, refetch }} disciplines={[]} />);
    screen.getAllByRole('button', { name: /retry/i })[0].click();
    expect(refetch).toHaveBeenCalled();
  });
  it('AC-WPVA-009 says restricted, never a zero, for a role that cannot read the money', () => {
    render(<PlanVsActualSection workOrderId="A" query={ok(data([wo('A', 'WO-1')], [], [], true))} disciplines={[]} />);
    expect(screen.getByRole('status').textContent).toMatch(/hidden for your role/i);
    expect(screen.queryByTestId('wo-page-pva-direct')).toBeNull();
  });
  it('shows one empty line when the work order has no figures in the read', () => {
    render(<PlanVsActualSection workOrderId="ZZ" query={ok(data([wo('A', 'WO-1')], []))} disciplines={[]} />);
    expect(screen.getByText(/No plan or actuals/)).toBeTruthy();
  });
  it('says "—, not known yet" rather than 0 when nothing is planned, and unknown revenue as such', () => {
    render(<PlanVsActualSection workOrderId="A" query={ok(data([wo('A', 'WO-1', { revenue: null, revenueComplete: false })], [line({ workOrderId: 'A', amount: '10.00' })]))} disciplines={[]} />);
    expect(screen.getByTestId('wo-page-pva-plan-direct').textContent).toBe('—Not known yet');
    expect(screen.getByTestId('wo-page-pva-revenue').textContent).toContain('—');
    expect(screen.getByTestId('wo-cost-figures-recovery')).toHaveTextContent('Revenue unknown');
  });

  // Walk PC3: the plan is entered on the work order's own page, with the project tab's dialog and gate.
  it('lets a reader who may plan open the work order plan from its own page; nobody else gets the action', () => {
    const d = data([wo('A', 'WO-1'), wo('C', 'WO-3', { status: 'Cancelled' })], [line({ workOrderId: 'A', amount: '10.00' }), line({ workOrderId: 'C', amount: '5.00' })]);
    const client = new QueryClient();
    const { rerender } = render(<QueryClientProvider client={client}><PlanVsActualSection workOrderId="A" projectId="p1" query={ok(d)} disciplines={discs} /></QueryClientProvider>);
    expect(screen.queryByRole('button', { name: 'Plan' })).toBeNull();
    rerender(<QueryClientProvider client={client}><PlanVsActualSection workOrderId="C" projectId="p1" query={ok(d)} disciplines={discs} canPlan /></QueryClientProvider>);
    expect(screen.queryByRole('button', { name: 'Plan' })).toBeNull();
    rerender(<QueryClientProvider client={client}><PlanVsActualSection workOrderId="A" projectId="p1" query={ok(d)} disciplines={discs} canPlan /></QueryClientProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }));
    expect(screen.getByRole('dialog', { name: /Plan for WO-1/ })).toBeInTheDocument();
  });
});

describe('cost view switch', () => {
  it('switches between categories and both direct and shared discipline rows without changing their amounts', () => {
    const d = data([wo('A', 'WO-1')], [line({ workOrderId: 'A', amount: '60.00', disciplineId: 'civ' }), line({ amount: '10.00', disciplineId: 'civ' })]);
    render(<MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={discs} /></MemoryRouter>);
    expect(screen.getByTestId('wo-page-pva-categories')).toBeVisible();
    expect(screen.queryByTestId('wo-page-pva-disciplines')).not.toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'By discipline' }));
    expect(screen.getByTestId('wo-page-pva-categories')).not.toBeVisible();
    const section = screen.getByTestId('wo-page-pva-disciplines');
    expect(section).toBeVisible();
    const rows = within(section).getAllByRole('row');
    expect(rows.some((row) => /Civil.*direct/i.test(row.textContent ?? ''))).toBe(true);
    expect(rows.some((row) => /Civil.*shared/i.test(row.textContent ?? ''))).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'By category' }));
    expect(screen.getByTestId('wo-page-pva-categories')).toBeVisible();
  });
});

describe('cost tab layout', () => {
  it('puts the figure tiles on the page above the section, and the section holds only its heading, switch, plan button and table', () => {
    const d = data([wo('A', 'WO-1')], [line({ workOrderId: 'A', amount: '10.00' })]);
    render(<PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} canPlan projectId="p" />);
    const region = screen.getByRole('region', { name: 'Cost by category' });
    expect(within(region).queryByTestId('wo-cost-figures')).toBeNull();
    expect(screen.getByTestId('wo-cost-figures').compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(region).getByTestId('wo-page-pva-categories')).toBeTruthy();
    expect(screen.getByTestId('wo-page-pva').contains(screen.getByTestId('wo-page-pva-result'))).toBe(true);
  });
  it('puts the line naming unknown figures between the tiles and the section', () => {
    const d = data([wo('A', 'WO-1', { revenue: null, revenueComplete: false })], [line({ workOrderId: 'A', amount: '10.00' })]);
    render(<PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} />);
    const tiles = screen.getByTestId('wo-cost-figures');
    const note = screen.getByTestId('wo-cost-figures-recovery');
    const region = screen.getByRole('region', { name: 'Cost by category' });
    expect(tiles.contains(note)).toBe(true);
    expect(tiles.compareDocumentPosition(region) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('category breakdown', () => {
  it('shows direct total before one row per category with unknown plans', () => {
    const d = data([wo('A', '1')], [line({ workOrderId: 'A', source: 'equipment_usage', amount: '10.00' }), line({ workOrderId: 'A', source: 'vendor_bill', amount: '20.00' })]);
    render(<PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} />);
    const rows = within(screen.getByTestId('wo-page-pva-categories')).getAllByRole('row');
    // No category has a plan, so there is no comparable subtotal row. The shared cost row closes the table.
    expect(rows).toHaveLength(5);
    expect(rows[4].textContent).toContain('Shared cost');
    expect(rows[1].textContent).toContain('Total direct cost');
    expect(rows[2].textContent).toContain('No plan');
    expect(rows[2].textContent).toContain('Not known yet');
  });
});


describe('CategoryBreakdown renderer', () => {
  it('renders planned and unknown categories in severity order with only the worst highlighted', () => {
    render(<CategoryBreakdown hasRecords currency="IDR" directPlan="100.00" directActual="250.00" rows={[
      { id: 'labour', plan: '100.00', actual: '89.99' },
      { id: 'material', plan: '100.00', actual: '90.00' },
      { id: 'equipment', plan: null, actual: '20.00' },
      { id: 'invoice', plan: '100.00', actual: '100.00' },
    ]} />);
    const rows = within(screen.getByTestId('wo-page-pva-categories')).getAllByRole('row');
    expect(rows.slice(2, 6).map((r) => r.getAttribute('data-testid'))).toEqual(['wo-category-invoice', 'wo-category-equipment', 'wo-category-material', 'wo-category-labour']);
    expect(rows[2].textContent).toContain('At plan');
    expect(rows[2].querySelector('.text-destructive')).toBeTruthy();
    expect(rows.slice(3, 6).every((r) => !r.querySelector('.text-destructive'))).toBe(true);
    expect(rows[3].textContent).toContain('Not known yet');
    expect(rows[3].textContent).toContain('No plan');
    expect(rows[4].textContent).toContain('Near limit');
    expect(rows[5].textContent).toContain('Within plan');
  });
});

describe('category actual basis', () => {
  it('shows the empty state and a working costs destination when no direct category exists', () => {
    render(<MemoryRouter><CategoryBreakdown hasRecords={false} currency="IDR" directPlan={null} directActual="0.00" rows={[]} /></MemoryRouter>);
    expect(screen.getByText('No costs are recorded for this work order yet.')).toBeTruthy();
    // Empty with no plan is one message and its link: no table of empty rows.
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByTestId('wo-page-pva-direct')).toBeNull();
    expect(screen.getByRole('link', { name: 'Open costs' })).toHaveAttribute('href', '/expenses');
  });
  it('keeps a real zero when a counted category exists', () => {
    render(<CategoryBreakdown hasRecords currency="IDR" directPlan={null} directActual="0.00" rows={[{id:'equipment', plan:null, actual:'0.00'}]} />);
    expect(screen.getByTestId('wo-category-equipment').textContent).toContain(formatTableMoney('0.00', 'IDR'));
  });
  it('names positive amounts left and over', () => {
    render(<CategoryBreakdown hasRecords currency="IDR" directPlan={null} directActual="110.00" rows={[{id:'equipment', plan:'100.00', actual:'110.00'}, {id:'labour', plan:'100.00', actual:'80.00'}]} />);
    expect(screen.getByTestId('wo-category-equipment').textContent).toContain('Over plan by ' + formatTableMoney('10.00', 'IDR'));
    expect(screen.getByTestId('wo-category-labour').textContent).toContain(formatTableMoney('20.00', 'IDR') + ' left');
  });
});

it('keeps labelled plan, actual and difference in the phone card when plans are unknown', () => {
  viewport.desktop = false;
  render(<CategoryBreakdown hasRecords currency="IDR" directPlan={null} directActual="10.00" rows={[{id:'equipment', plan:null, actual:'10.00'}]} />);
  const row = screen.getByTestId('wo-category-equipment');
  expect(within(row).getByText('Plan')).toBeVisible();
  expect(within(row).getByText('Actual')).toBeVisible();
  expect(within(row).getByText('Difference')).toBeVisible();
});


describe.each([
  { lang: 'en', numberLocale: 'en-US', noRecords: 'No costs are recorded for this work order yet.', noDirect: 'No direct costs in IDR are included in this breakdown. Other records may be excluded or use another currency.' },
  { lang: 'id', numberLocale: 'id-ID', noRecords: 'Belum ada biaya tercatat untuk Perintah kerja ini.', noDirect: 'Tidak ada biaya langsung dalam IDR yang termasuk dalam rincian ini. Catatan lain mungkin tidak dihitung atau menggunakan mata uang lain.' },
])('empty basis in $lang', ({ lang, numberLocale, noRecords, noDirect }) => {
  const cases: Array<{ name: string; entries: () => CostAmountLine[]; message: 'none' | 'other'; margin: 'known' | 'foreign' }> = [
    { name: 'no records', entries: () => [line({ workOrderId: 'B', amount: '40.00' })], message: 'none', margin: 'known' },
    { name: 'excluded equipment', entries: () => [line({ workOrderId: 'A', source: 'equipment_usage', reason: 'not-posted', amount: null })], message: 'other', margin: 'known' },
    { name: 'purchase commitment', entries: () => [line({ workOrderId: 'A', source: 'purchase_order', reason: 'commitment', amount: null })], message: 'other', margin: 'known' },
    { name: 'foreign currency', entries: () => [line({ workOrderId: 'A', currency: 'USD', amount: '25.00' })], message: 'other', margin: 'foreign' },
  ];
  it.each(cases)('$name keeps canonical direct cost, variance and margin', ({ entries, message, margin }) => {
    setActiveLocale({ locale: lang, numberLocale, timezone: 'UTC' });
    const i18n = createInstance();
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva', 'common'], initAsync: false, interpolation: { escapeValue: false }, resources: { id: { workOrderPva: idPva, common: idCommon }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    const d = data([wo('A', '1'), wo('B', '2')], entries(), [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '500.00', note: null }]);
    render(<MemoryRouter><I18nextProvider i18n={i18n}><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} /></I18nextProvider></MemoryRouter>);
    expect(screen.getByTestId('wo-page-pva-categories-empty')).toHaveTextContent(message === 'none' ? noRecords : noDirect);
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toBe(formatTableMoney('0.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct').closest('tr')!.textContent).toContain(formatTableMoney('500.00', 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct-margin').textContent).toContain(margin === 'foreign' ? '—' : formatTableMoney('1000.00', 'IDR'));
    if (margin === 'foreign') expect(screen.getByTestId('wo-page-pva-other-USD').textContent).toBe(formatTableMoney('25.00', 'USD'));
  });
  it.each([
    { name: 'counted zero', amount: '0.00', reason: 'counted', direct: '0.00', margin: '1000.00' },
    { name: 'unresolved direct', amount: null, reason: 'unresolved-direct', direct: null, margin: null },
  ] as const)('$name keeps the category and canonical values', ({ amount, reason, direct, margin }) => {
    setActiveLocale({ locale: lang, numberLocale, timezone: 'UTC' });
    const i18n = createInstance();
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva', 'common'], initAsync: false, interpolation: { escapeValue: false }, resources: { id: { workOrderPva: idPva, common: idCommon }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    const d = data([wo('A', '1')], [line({ workOrderId: 'A', source: 'equipment_usage', reason, amount })]);
    render(<MemoryRouter><I18nextProvider i18n={i18n}><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} /></I18nextProvider></MemoryRouter>);
    expect(screen.queryByTestId('wo-page-pva-categories-empty')).toBeNull();
    expect(screen.getByTestId('wo-category-equipment')).toBeVisible();
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toBe(direct === null ? (lang === 'id' ? 'Tidak diketahui' : 'Unknown') : formatTableMoney(direct, 'IDR'));
    expect(screen.getByTestId('wo-page-pva-direct-margin').textContent).toContain(margin === null ? '—' : formatTableMoney(margin, 'IDR'));
  });

});

describe.each([
  { lang: 'en', locale: 'en-US', subtotal: 'Comparable categories subtotal', none: 'No comparable categories', left: 'left', over: 'Over plan by' },
  { lang: 'id', locale: 'id-ID', subtotal: 'Subtotal kategori yang dapat dibandingkan', none: 'Tidak ada kategori yang dapat dibandingkan', left: 'Sisa', over: 'Lebih' },
])('comparable categories in $lang', ({ lang, locale, subtotal, none, left, over }) => {
  function renderCategories(rows: React.ComponentProps<typeof CategoryBreakdown>['rows']) {
    setActiveLocale({ locale: lang, numberLocale: locale, timezone: 'UTC' });
    const i18n = createInstance();
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva', 'common'], initAsync: false, interpolation: { escapeValue: false }, resources: { id: { workOrderPva: idPva, common: idCommon }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><CategoryBreakdown hasRecords currency="USD" directPlan="100.00" directActual="120.00" rows={rows} /></I18nextProvider>);
  }
  it('does not show a subtotal to a restricted reader', () => {
    const i18n = createInstance();
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initAsync: false, resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><PlanVsActualSection workOrderId="A" query={ok(data([wo('A', '1')], [line({ workOrderId: 'A', amount: '100.00' })], [], true))} disciplines={[]} /></I18nextProvider>);
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.queryByTestId('wo-category-subtotal')).toBeNull();
    expect(screen.queryByTestId('wo-category-direct-total')).toBeNull();
  });
  it('sums only known pairs exactly and keeps the whole direct comparison separate', () => {
    renderCategories([{ id: 'labour', plan: '0.10', actual: '0.30' }, { id: 'equipment', plan: '0.20', actual: '0.10' }, { id: 'material', plan: null, actual: '99.00' }, { id: 'invoice', plan: '9.00', actual: null }]);
    const row = screen.getByTestId('wo-category-subtotal');
    expect(row.textContent).toContain(subtotal);
    expect(row.textContent).toContain(formatTableMoney('0.30', 'USD'));
    expect(row.textContent).toContain(formatTableMoney('0.40', 'USD'));
    expect(row.textContent).toContain(formatTableMoney('0.10', 'USD'));
    expect(row.textContent).toContain(over);
    const direct = screen.getByTestId('wo-category-direct-total');
    expect(direct.textContent).toContain(formatTableMoney('100.00', 'USD'));
    expect(direct.textContent).toContain(formatTableMoney('120.00', 'USD'));
    expect(direct.textContent).toContain(formatTableMoney('20.00', 'USD'));
  });
  it('draws no subtotal row when no category has a comparable pair', () => {
    renderCategories([{ id: 'labour', plan: null, actual: '0.00' }, { id: 'equipment', plan: '0.00', actual: null }]);
    expect(screen.queryByTestId('wo-category-subtotal')).toBeNull();
    expect(screen.queryByText(none)).toBeNull();
  });
  it('shows a known zero pair as a real subtotal', () => {
    renderCategories([{ id: 'labour', plan: '0.00', actual: '0.00' }]);
    const row = screen.getByTestId('wo-category-subtotal');
    expect(row.textContent).not.toContain(none);
    expect(row.textContent).toContain(formatTableMoney('0.00', 'USD'));
  });
  it('includes all known zero and negative values', () => {
    renderCategories([{ id: 'labour', plan: '0.00', actual: '0.00' }, { id: 'equipment', plan: '-2.00', actual: '-3.00' }]);
    const row = screen.getByTestId('wo-category-subtotal');
    expect(row.textContent).toContain(formatTableMoney('-2.00', 'USD'));
    expect(row.textContent).toContain(formatTableMoney('-3.00', 'USD'));
    expect(row.textContent).toContain(formatTableMoney('1.00', 'USD'));
    expect(row.textContent).toContain(left);
  });
});

describe.each([{ lang: 'en', word: 'At plan' }, { lang: 'id', word: 'Sesuai rencana' }] as const)('equal category plan in $lang', ({ lang, word }) => {
  it('keeps the threshold while describing equality without excess', () => {
    const i18n = createInstance();
    void i18n.init({ lng: lang, defaultNS: 'workOrderPva', initAsync: false, resources: { en: { workOrderPva: enPva }, id: { workOrderPva: idPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><CategoryBreakdown hasRecords currency="IDR" directPlan="100.00" directActual="100.00" rows={[{ id: 'labour', plan: '100.00', actual: '100.00' }]} /></I18nextProvider>);
    const row = screen.getByTestId('wo-category-labour');
    expect(row.textContent).toContain(word);
    expect(row.textContent).not.toMatch(/Over plan|Melebihi rencana/);
    expect(row.querySelector('.text-destructive')).toBeTruthy();
  });
});

describe('configured category breakdown on the work order page', () => {
  const grouped = (lines: CostAmountLine[], categoryGroups: WorkOrderCategoryGrouping[]) => {
    const workOrders = [wo('A', 'WO-1')];
    return { workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines, plans: [], split: null, restricted: false, categoryGroups }) };
  };

  it('shows display names, planned-only and actual-only categories and unclassified actuals in accessible drilldowns', () => {
    const lines = [
      line({ workOrderId: 'A', source: 'vendor_bill', recordId: 'vb-1', amount: '10.00', categoryId: 'cat-site' }),
      line({ workOrderId: 'A', source: 'equipment_usage', recordId: 'eq-1', amount: '5.00', categoryId: 'cat-site', reference: 'EQ-1' }),
      line({ workOrderId: 'A', source: 'expense_claim', recordId: 'cl-1', amount: '3.00' }),
    ];
    const d = grouped(lines, [{
      workOrderId: 'A', currency: 'IDR', categories: [
        { categoryId: 'cat-plan', name: 'Mobilization', plan: '40.00', actual: null },
        { categoryId: 'cat-site', name: 'Site works', plan: '12.00', actual: '15.00' },
        { categoryId: 'cat-only', name: 'Actual only', plan: null, actual: '3.00' },
      ],
    }]);
    const i18n = createInstance();
    void i18n.init({ lng: 'en', fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initAsync: false,
      resources: { en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    const table = screen.getByTestId('wo-page-pva-categories');
    expect(within(table).getByText(/Site works/)).toBeTruthy();
    expect(within(table).getByText(/Mobilization/)).toBeTruthy();
    expect(within(table).queryByText('Supplier invoices')).toBeNull();
    expect(screen.getByTestId('wo-category-cat-plan').textContent).toContain(formatTableMoney('40.00', 'IDR'));
    expect(screen.getByTestId('wo-category-cat-plan').textContent).toContain('Unknown');
    expect(screen.getByTestId('wo-category-cat-only').textContent).toContain('No plan');
    expect(screen.getByTestId(`wo-category-${UNCLASSIFIED_CATEGORY_ID}`).textContent).toContain('Uncategorised');
    expect(screen.getByTestId(`wo-category-${UNCLASSIFIED_CATEGORY_ID}`).textContent).toContain(formatTableMoney('3.00', 'IDR'));
    // The whole direct comparison and known-pairs subtotal remain separate and exact.
    expect(screen.getByTestId('wo-category-direct-total').textContent).toContain(formatTableMoney('18.00', 'IDR'));
    expect(screen.getByTestId('wo-category-subtotal').textContent).toContain(formatTableMoney('12.00', 'IDR'));
    expect(screen.getByTestId('wo-category-subtotal').textContent).toContain(formatTableMoney('15.00', 'IDR'));
    // Expanding the organisation category shows both source lines assigned to it, and nothing unassigned.
    const toggle = within(screen.getByTestId('wo-category-cat-site')).getByRole('button', { name: /Site works/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('wo-category-item-cat-site-0')).toBeVisible();
    expect(screen.getByTestId('wo-category-item-cat-site-1')).toBeVisible();
    expect(screen.queryByTestId('wo-category-item-cat-site-2')).toBeNull();
    expect(screen.queryByText('CL-1')).toBeNull();
  });

  it('hides configured category figures from a restricted reader', () => {
    const workOrders = [wo('A', 'WO-1')];
    const lines = [line({ workOrderId: 'A', amount: '10.00', categoryId: 'cat-site' })];
    const d = { workOrders, plans: [], split: null, rollup: rollupProject({ workOrders, lines, plans: [], split: null, restricted: true,
      categoryGroups: [{ workOrderId: 'A', currency: 'IDR', categories: [{ categoryId: 'cat-site', name: 'Site works', plan: '5.00', actual: '10.00' }] }] }) };
    render(<PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} />);
    expect(screen.getByRole('status').textContent).toMatch(/hidden for your role/i);
    expect(screen.queryByTestId('wo-page-pva-categories')).toBeNull();
  });
});

describe('MP3.12 the database category rollup on the work order page', () => {
  const rollup = {
    categories: [
      { id: 'mat', name: 'Materials', archived: false, plan: '200.00', actual: '150.00' },
      { id: 'old', name: 'Old works', archived: true, plan: null, actual: '10.00' },
    ],
    uncategorised: { actual: '50.00' },
    unallocated: { plan: '300.00' },
    lines: [{ source: 'expense_claim', recordId: 'claim-1', categoryId: 'mat' }],
  };
  const lines = () => [
    line({ workOrderId: 'A', source: 'expense_claim', recordId: 'claim-1', amount: '150.00' }),
    line({ workOrderId: 'A', source: 'expense_claim', recordId: 'claim-2', amount: '50.00' }),
    line({ workOrderId: 'A', source: 'expense_claim', recordId: 'claim-3', amount: '10.00' }),
  ];

  it('shows the organisation categories, Uncategorised with its amount and the Unallocated plan', () => {
    const d = data([wo('A', 'WO-1')], lines(), [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '500.00', note: null }]);
    render(<MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} categoryRollup={rollup} /></MemoryRouter>);
    expect(screen.getByTestId('wo-category-mat').textContent).toContain('Materials');
    expect(screen.getByTestId('wo-category-mat').textContent).toContain(formatTableMoney('150.00', 'IDR'));
    expect(screen.getByTestId('wo-category-old').textContent).toContain('Old works (archived)');
    const unc = screen.getByTestId(`wo-category-${UNCLASSIFIED_CATEGORY_ID}`);
    expect(unc.textContent).toContain('Uncategorised');
    expect(unc.textContent).toContain(formatTableMoney('50.00', 'IDR'));
    const una = screen.getByTestId('wo-category-unallocated');
    expect(una.textContent).toContain('Unallocated');
    expect(una.textContent).toContain(formatTableMoney('300.00', 'IDR'));
    // Unallocated has a plan only: it stays out of the comparable subtotal (Materials 200 against 150 only).
    expect(screen.getByTestId('wo-category-subtotal').textContent).toContain(formatTableMoney('200.00', 'IDR'));
    // The source grouping is replaced, not shown beside it.
    expect(screen.queryByText('Claims')).toBeNull();
  });

  it('compares each category with its own plan, in the difference card, the rows and their items, in Bahasa Indonesia', () => {
    const i18n = createInstance();
    void i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva', 'common'], initAsync: false, interpolation: { escapeValue: false },
      resources: { id: { workOrderPva: idPva, common: idCommon }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    const d = data([wo('A', 'WO-1')], lines(), [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '200.00', note: null }]);
    const over = { ...rollup, categories: [{ ...rollup.categories[0], plan: '100.00' }, rollup.categories[1]], unallocated: { plan: '100.00' } };
    render(<I18nextProvider i18n={i18n}><MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} categoryRollup={over} /></MemoryRouter></I18nextProvider>);
    // One category is over its plan. Uncategorised and Unallocated have only one of the two amounts, so they do not count.
    expect(screen.getByTestId('wo-cost-figure-difference')).toHaveTextContent('Di atas rencana, 1 kategori');
    const mat = screen.getByTestId('wo-category-mat');
    expect(mat.textContent).toContain(`Lebih ${formatTableMoney('50.00', 'IDR')}`);
    // The count noun follows the kind of the lines: the one line in Materials is a claim.
    expect(mat).toHaveTextContent('1 klaim');
    expect(mat).not.toHaveTextContent('claim');
    // An unknown plan reads as not known yet, never as zero.
    expect(screen.getByTestId('wo-category-old')).toHaveTextContent('—Belum diketahui');
    const unc = screen.getByTestId(`wo-category-${UNCLASSIFIED_CATEGORY_ID}`);
    expect(unc).toHaveTextContent('Tanpa kategori');
    expect(unc).toHaveTextContent('—Belum diketahui');
    // The two claims without a category are counted in Indonesian, not with the English fallback.
    expect(unc).toHaveTextContent('2 klaim');
    expect(unc).not.toHaveTextContent('claims');
    expect(screen.getByTestId('wo-category-unallocated')).toHaveTextContent('Belum dialokasikan');
    // Only the claim the database put in Materials opens under Materials.
    fireEvent.click(within(mat).getByRole('button', { name: /Materials/ }));
    fireEvent.click(within(screen.getByTestId('wo-category-item-mat-0')).getByRole('button'));
    expect(screen.getByTestId('wo-category-line-claim-1')).toBeInTheDocument();
    expect(screen.queryByTestId('wo-category-line-claim-2')).toBeNull();
  });

  describe('while the category read has no answer', () => {
    const plan: PlanLine[] = [{ id: 'p', workOrderId: 'A', disciplineId: null, kind: 'direct_budget', value: '500.00', note: null }];
    const show = (categoryRead: React.ComponentProps<typeof PlanVsActualSection>['categoryRead'], restricted = false) =>
      render(<MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(data([wo('A', 'WO-1')], lines(), plan, restricted))} disciplines={[]} categoryRollup={null} categoryRead={categoryRead} /></MemoryRouter>);
    const otherFiguresStay = () => {
      expect(screen.getByTestId('wo-cost-figure-plan').textContent).toContain(formatTableMoney('500.00', 'IDR'));
      expect(screen.getByTestId('wo-cost-figure-actual').textContent).toContain(formatTableMoney('210.00', 'IDR'));
      // Neither the table nor the source grouping stands in for the missing answer.
      expect(screen.queryByTestId('wo-page-pva-categories')).toBeNull();
      expect(screen.queryByTestId('wo-category-claims')).toBeNull();
    };

    it('shows the loading state in place of the table while it loads', () => {
      show({ isPending: true, isError: false, error: null, refetch: vi.fn() });
      expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
      otherFiguresStay();
    });

    it('shows the read error with a retry when it fails', () => {
      const refetch = vi.fn();
      show({ isPending: false, isError: true, error: new Error('network'), refetch });
      expect(screen.getByText('Cost by category could not be loaded.')).toBeInTheDocument();
      otherFiguresStay();
      fireEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it('shows the hidden-figures line, not an error, when the category read is refused', () => {
      show({ isPending: false, isError: true, error: Object.assign(new Error('not authorized'), { code: '42501' }), refetch: vi.fn() });
      expect(screen.getByTestId('wo-page-pva-categories-hidden')).toHaveTextContent(/hidden for your role/i);
      expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
      otherFiguresStay();
    });

    it('keeps the hidden-figures line for a caller who may not read costs, whose category read never starts', () => {
      show({ isPending: true, isError: false, error: null, refetch: vi.fn() }, true);
      expect(screen.getByTestId('wo-page-pva-hidden')).toHaveTextContent(/hidden for your role/i);
      expect(screen.queryByTestId('liststate-loading')).toBeNull();
      expect(screen.queryByRole('button', { name: /retry/i })).toBeNull();
    });
  });

  it('shows no Uncategorised and no Unallocated row when the database returns none', () => {
    const d = data([wo('A', 'WO-1')], [lines()[0]]);
    render(<MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]}
      categoryRollup={{ ...rollup, categories: [rollup.categories[0]], uncategorised: null, unallocated: null }} /></MemoryRouter>);
    expect(screen.queryByTestId(`wo-category-${UNCLASSIFIED_CATEGORY_ID}`)).toBeNull();
    expect(screen.queryByTestId('wo-category-unallocated')).toBeNull();
  });

  it('keeps the source grouping while the organisation has no category on this work order', () => {
    const d = data([wo('A', 'WO-1')], [line({ workOrderId: 'A', source: 'vendor_bill', amount: '40.00' })]);
    render(<MemoryRouter><PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]}
      categoryRollup={{ categories: [], uncategorised: { actual: '40.00' }, unallocated: null, lines: [] }} /></MemoryRouter>);
    expect(screen.getByTestId('wo-category-invoice')).toBeTruthy();
    expect(screen.queryByTestId(`wo-category-${UNCLASSIFIED_CATEGORY_ID}`)).toBeNull();
  });
});
