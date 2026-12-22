import React from 'react';
import { MemoryRouter } from 'react-router';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import idPva from '../../public/locales/id/workOrderPva.json';
import enPva from '../../public/locales/en/workOrderPva.json';
import { formatTableMoney } from '@/src/lib/format';
import { setActiveLocale } from '@/src/lib/locale/activeLocale';
import { rollupProject, type CostAmountLine, type PvaWorkOrder, type PlanLine } from '@/src/lib/workOrderPlanVsActual';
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
    void i18n.init({ lng: 'id', fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initImmediate: false, interpolation: { escapeValue: false },
      resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><PlanVsActualSection workOrderId="A" query={ok(data([wo('A', 'WO-1')], [line({ workOrderId: 'A', amount: '1500000.00' })]))} disciplines={discs} /></I18nextProvider>);
    expect(screen.getAllByText('Biaya langsung').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Biaya bersama').length).toBeGreaterThan(0);
    expect(screen.getByTestId('wo-page-pva-direct').textContent).toMatch(/1\.500\.000/);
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
  it('says "No plan" rather than 0 when nothing is planned, and unknown revenue as such', () => {
    render(<PlanVsActualSection workOrderId="A" query={ok(data([wo('A', 'WO-1', { revenue: null, revenueComplete: false })], [line({ workOrderId: 'A', amount: '10.00' })]))} disciplines={[]} />);
    expect(screen.getByTestId('wo-page-pva-plan-direct').textContent).toBe('No plan');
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
  it('shows the failed section as one plain line with a retry, no tinted box', () => {
    render(<PlanVsActualSection workOrderId="A" query={{ isPending: false, isError: true, refetch: vi.fn() }} disciplines={[]} />);
    const alert = screen.getByText(/Cost by category could not be loaded/).closest('[role="alert"]') as HTMLElement;
    expect(alert.className).not.toContain('bg-destructive');
    expect(alert.className).not.toContain('border-destructive');
  });
});

describe('category breakdown', () => {
  it('shows direct total before one row per category with unknown plans', () => {
    const d = data([wo('A', '1')], [line({ workOrderId: 'A', source: 'equipment_usage', amount: '10.00' }), line({ workOrderId: 'A', source: 'vendor_bill', amount: '20.00' })]);
    render(<PlanVsActualSection workOrderId="A" query={ok(d)} disciplines={[]} />);
    const rows = within(screen.getByTestId('wo-page-pva-categories')).getAllByRole('row');
    // The shared cost row now sits under the subtotal, inside the breakdown table.
    expect(rows).toHaveLength(6);
    expect(rows[5].textContent).toContain('Shared cost');
    expect(rows[1].textContent).toContain('Direct cost');
    expect(rows[2].textContent).toContain('No plan');
    expect(rows[2].textContent).toContain('Unknown');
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
    expect(rows[3].textContent).toContain('Unknown');
    expect(rows[3].textContent).toContain('No plan');
    expect(rows[4].textContent).toContain('Near limit');
    expect(rows[5].textContent).toContain('Within plan');
  });
});

describe('category actual basis', () => {
  it('shows the empty state and a working costs destination when no direct category exists', () => {
    render(<MemoryRouter><CategoryBreakdown hasRecords={false} currency="IDR" directPlan={null} directActual="0.00" rows={[]} /></MemoryRouter>);
    expect(screen.getByText('No costs are recorded for this work order yet.')).toBeTruthy();
    // The total row stays, so a real zero is never hidden behind the empty line.
    expect(screen.getByTestId('wo-page-pva-direct')).toBeTruthy();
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
  expect(within(row).getByText('Left or over')).toBeVisible();
});


describe.each([
  { lang: 'en', numberLocale: 'en-US', noRecords: 'No costs are recorded for this work order yet.', noDirect: 'No direct costs in IDR are included in this breakdown. Other records may be excluded or use another currency.' },
  { lang: 'id', numberLocale: 'id-ID', noRecords: 'Belum ada biaya tercatat untuk SPK ini.', noDirect: 'Tidak ada biaya langsung dalam IDR yang termasuk dalam rincian ini. Catatan lain mungkin tidak dihitung atau menggunakan mata uang lain.' },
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
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initImmediate: false, interpolation: { escapeValue: false }, resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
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
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initImmediate: false, interpolation: { escapeValue: false }, resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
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
  { lang: 'id', locale: 'id-ID', subtotal: 'Subtotal kategori yang dapat dibandingkan', none: 'Tidak ada kategori yang dapat dibandingkan', left: 'Sisa', over: 'Melebihi rencana' },
])('comparable categories in $lang', ({ lang, locale, subtotal, none, left, over }) => {
  function renderCategories(rows: React.ComponentProps<typeof CategoryBreakdown>['rows']) {
    setActiveLocale({ locale: lang, numberLocale: locale, timezone: 'UTC' });
    const i18n = createInstance();
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initImmediate: false, interpolation: { escapeValue: false }, resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><CategoryBreakdown hasRecords currency="USD" directPlan="100.00" directActual="120.00" rows={rows} /></I18nextProvider>);
  }
  it('does not show a subtotal to a restricted reader', () => {
    const i18n = createInstance();
    void i18n.init({ lng: lang, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva'], initImmediate: false, resources: { id: { workOrderPva: idPva }, en: { workOrderPva: enPva } }, react: { useSuspense: false } });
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
  it('distinguishes no comparable pairs from a real zero', () => {
    renderCategories([{ id: 'labour', plan: null, actual: '0.00' }, { id: 'equipment', plan: '0.00', actual: null }]);
    const row = screen.getByTestId('wo-category-subtotal');
    expect(row.textContent).toContain(none);
    expect(row.textContent).not.toContain(formatTableMoney('0.00', 'USD'));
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
    void i18n.init({ lng: lang, defaultNS: 'workOrderPva', initImmediate: false, resources: { en: { workOrderPva: enPva }, id: { workOrderPva: idPva } }, react: { useSuspense: false } });
    render(<I18nextProvider i18n={i18n}><CategoryBreakdown hasRecords currency="IDR" directPlan="100.00" directActual="100.00" rows={[{ id: 'labour', plan: '100.00', actual: '100.00' }]} /></I18nextProvider>);
    const row = screen.getByTestId('wo-category-labour');
    expect(row.textContent).toContain(word);
    expect(row.textContent).not.toMatch(/Over plan|Melebihi rencana/);
    expect(row.querySelector('.text-destructive')).toBeTruthy();
  });
});
