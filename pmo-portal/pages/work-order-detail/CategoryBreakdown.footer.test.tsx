import React from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import idPva from '../../public/locales/id/workOrderPva.json';
import enPva from '../../public/locales/en/workOrderPva.json';
import idCommon from '../../public/locales/id/common.json';
import enCommon from '../../public/locales/en/common.json';
import idWo from '../../public/locales/id/workOrders.json';
import enWo from '../../public/locales/en/workOrders.json';
import { CategoryBreakdown, PlanVsActualSection } from './PlanVsActualSection';

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));

function i18n(lng: 'en' | 'id') {
  const instance = createInstance();
  void instance.init({ lng, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva', 'workOrders', 'common'], initImmediate: false, interpolation: { escapeValue: false },
    resources: { id: { workOrderPva: idPva, workOrders: idWo, common: idCommon }, en: { workOrderPva: enPva, workOrders: enWo, common: enCommon } }, react: { useSuspense: false } });
  return instance;
}
const view = (lng: 'en' | 'id', extra: Partial<React.ComponentProps<typeof CategoryBreakdown>> = {}) => render(
  <I18nextProvider i18n={i18n(lng)}><MemoryRouter>
    <CategoryBreakdown workOrderId="w" currency="IDR" directPlan="1000" directActual="1200" hasRecords
      rows={[{ id: 'equipment', plan: null, actual: '1200' }]} sharedPlan="300" sharedActual="350" commitmentCount={2} {...extra} />
  </MemoryRouter></I18nextProvider>);

describe('breakdown table footer rows', () => {
  it('shows purchase commitments as not counted, with the reason, and shared cost with plan, actual and difference', () => {
    view('en');
    const commitments = screen.getByTestId('wo-cost-commitments');
    expect(commitments).toHaveTextContent('Purchase commitments');
    expect(commitments).toHaveTextContent('Not counted until the supplier bill is recorded');
    expect(commitments).toHaveTextContent('Not counted yet');
    const shared = screen.getByTestId('wo-category-shared');
    expect(shared).toHaveTextContent('Shared cost');
    expect(shared).toHaveTextContent('Over plan by');
    expect(shared).toHaveTextContent('Over plan');
  });
  it('puts the footer rows after the categories and says them in Indonesian', () => {
    view('id');
    const rows = within(screen.getByTestId('wo-page-pva-categories')).getAllByRole('row').map((r) => r.getAttribute('data-testid'));
    expect(rows.slice(-3)).toEqual(['wo-category-equipment', 'wo-cost-commitments', 'wo-category-shared']);
    expect(screen.getByTestId('wo-cost-commitments')).toHaveTextContent('Komitmen pembelian');
    expect(screen.getByTestId('wo-cost-commitments')).toHaveTextContent('Belum dihitung');
    expect(screen.getByTestId('wo-category-shared')).toHaveTextContent('Biaya bersama');
  });
  it('leaves both rows out when there is no commitment and no shared cost', () => {
    view('en', { sharedPlan: undefined, sharedActual: undefined, commitmentCount: 0 });
    expect(screen.queryByTestId('wo-cost-commitments')).toBeNull();
    expect(screen.queryByTestId('wo-category-shared')).toBeNull();
  });
});

describe('breakdown section states', () => {
  const failedQuery = { isPending: false, isError: true, refetch: vi.fn() };
  it('names the failed section in the approved wording, with no number, in both languages', () => {
    const { unmount } = render(<I18nextProvider i18n={i18n('en')}><MemoryRouter><PlanVsActualSection workOrderId="w" query={failedQuery} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    expect(screen.getByRole('heading', { name: 'Cost by category' })).toBeInTheDocument();
    expect(screen.getByText(/Cost by category could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByTestId('wo-page-pva-direct')).toBeNull();
    unmount();
    render(<I18nextProvider i18n={i18n('id')}><MemoryRouter><PlanVsActualSection workOrderId="w" query={failedQuery} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    expect(screen.getByRole('heading', { name: 'Biaya per kategori' })).toBeInTheDocument();
    expect(screen.getByText(/Biaya per kategori tidak dapat dimuat/)).toBeInTheDocument();
  });
  it('draws no frame for a role that cannot see prices and says why once', () => {
    const data = { workOrders: [], plans: [], split: null, rollup: { restricted: true, workOrders: [] } } as never;
    render(<I18nextProvider i18n={i18n('id')}><MemoryRouter><PlanVsActualSection workOrderId="w" query={{ data, isPending: false, isError: false, refetch: vi.fn() }} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    expect(screen.getByTestId('wo-page-pva-hidden')).toHaveTextContent('Rencana dan biaya disembunyikan untuk peran Anda. Minta akses ke admin.');
    expect(screen.queryByRole('heading', { name: 'Biaya per kategori' })).toBeNull();
  });
  it('says the approved empty line with its link to the costs', () => {
    view('id', { rows: [], directPlan: null, sharedPlan: undefined, sharedActual: undefined, commitmentCount: 0, hasRecords: false });
    expect(screen.getByTestId('wo-page-pva-categories-empty')).toHaveTextContent('Belum ada biaya tercatat untuk Perintah kerja ini.');
    expect(screen.getByRole('link', { name: 'Buka biaya' })).toHaveAttribute('href', '/expenses');
    // One message and its link: no table of empty rows.
    expect(screen.queryByRole('table')).toBeNull();
  });
  it('keeps the table when the empty work order still has a plan, so the plan is not hidden', () => {
    view('en', { rows: [], directPlan: '500', directActual: '0', sharedPlan: undefined, sharedActual: undefined, commitmentCount: 0, hasRecords: false });
    expect(screen.getByRole('table')).toBeInTheDocument();
  });
  it('opens the cost ledger from the commitments row, because the breakdown draws no ledger', () => {
    const onOpenLedger = vi.fn();
    const line = (source: string, id: string) => ({ source, recordId: id, occurredOn: null, reference: id, quantity: null, quantityUnit: null, disciplineId: null });
    view('en', { onOpenLedger, ledgerGroups: [{ source: 'purchase_order', lines: [line('purchase_order', 'po1'), line('purchase_order', 'po2')], totals: [], disciplines: [], restricted: false }] as never });
    screen.getByRole('button', { name: 'View 2 lines in cost ledger' }).click();
    expect(onOpenLedger).toHaveBeenCalled();
  });
  it('keeps the one-line hidden notice and a way to the cost records for a restricted role', () => {
    const data = { workOrders: [], plans: [], split: null, rollup: { restricted: true, workOrders: [] } } as never;
    const onOpenLedger = vi.fn();
    render(<I18nextProvider i18n={i18n('en')}><MemoryRouter><PlanVsActualSection workOrderId="w" onOpenLedger={onOpenLedger} query={{ data, isPending: false, isError: false, refetch: vi.fn() }} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    screen.getByRole('button', { name: 'Open cost records' }).click();
    expect(onOpenLedger).toHaveBeenCalled();
  });
  it('keeps the six figure tiles in place, failed, when the section fails, each with its retry beside the section retry', () => {
    render(<I18nextProvider i18n={i18n('en')}><MemoryRouter><PlanVsActualSection workOrderId="w" query={failedQuery} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    expect(screen.getAllByTestId(/^wo-cost-figure-/)).toHaveLength(6);
    expect(screen.getAllByRole('button', { name: /retry/i })).toHaveLength(7);
  });
  it('opens the whole cost ledger from one link under the breakdown, so every cost record stays reachable', () => {
    const onOpenLedger = vi.fn();
    const rollupLine = { source: 'vendor_bill', recordId: '1', projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn: null, reference: 'Invoice', currency: 'IDR', amount: '100.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null };
    const workOrders = [{ id: 'w', woNumber: 'W1', title: 'Work', status: 'Issued', currency: 'IDR', revenue: '0.00', revenueComplete: true }];
    const data = { workOrders, plans: [], split: null, rollup: { restricted: false, workOrders: [{ workOrderId: 'w', plan: { direct_budget: null, indirect_budget: null }, direct: '100.00', allocated: null, lines: [rollupLine], directByCategory: { invoice: '100.00' }, disciplines: [], otherCurrency: [], directMargin: { amount: null }, result: { amount: null } }] } } as never;
    const group = { source: 'timesheet_entry', lines: [{ source: 'timesheet_entry', recordId: 't1' }, { source: 'timesheet_entry', recordId: 't2' }], totals: [], disciplines: [], restricted: false } as never;
    render(<I18nextProvider i18n={i18n('en')}><MemoryRouter><PlanVsActualSection workOrderId="w" onOpenLedger={onOpenLedger} ledgerGroups={[group]} query={{ data, isPending: false, isError: false, refetch: vi.fn() }} disciplines={[]} /></MemoryRouter></I18nextProvider>);
    screen.getByTestId('wo-cost-ledger-open').click();
    expect(onOpenLedger).toHaveBeenCalled();
  });
  it('says "Not known yet" under a dash when a category has no readable actual, and keeps no dash note on an item without a quantity', () => {
    const claim = { source: 'expense_claim', recordId: 'c1', projectId: 'p', workOrderId: 'w', disciplineId: null, occurredOn: '2026-11-18', reference: 'EXP-1', currency: 'IDR', amount: '100.00', reason: 'counted', quantity: null, quantityUnit: null, personId: null } as never;
    view('en', { rows: [{ id: 'claims', plan: '500', actual: null }, { id: 'invoice', plan: null, actual: '100' }], lines: [claim], directPlan: '500', sharedPlan: undefined, sharedActual: undefined, commitmentCount: 0 });
    expect(screen.getByTestId('wo-category-claims')).toHaveTextContent('Not known yet');
    fireEvent.click(within(screen.getByTestId('wo-category-claims')).getByRole('button'));
    expect(screen.getByTestId('wo-category-item-claims-0').textContent).not.toContain('·');
  });
});
