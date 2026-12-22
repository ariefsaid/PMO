import React from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import idPva from '../../public/locales/id/workOrderPva.json';
import enPva from '../../public/locales/en/workOrderPva.json';
import idWo from '../../public/locales/id/workOrders.json';
import enWo from '../../public/locales/en/workOrders.json';
import { CategoryBreakdown } from './PlanVsActualSection';

vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));

function i18n(lng: 'en' | 'id') {
  const instance = createInstance();
  void instance.init({ lng, fallbackLng: 'en', defaultNS: 'workOrderPva', ns: ['workOrderPva', 'workOrders'], initImmediate: false, interpolation: { escapeValue: false },
    resources: { id: { workOrderPva: idPva, workOrders: idWo }, en: { workOrderPva: enPva, workOrders: enWo } }, react: { useSuspense: false } });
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
    const commitments = screen.getByTestId('wo-category-commitments');
    expect(commitments).toHaveTextContent('Purchase commitments');
    expect(commitments).toHaveTextContent('Not counted until the supplier bill is recorded');
    expect(commitments).toHaveTextContent('Not counted yet');
    const shared = screen.getByTestId('wo-category-shared');
    expect(shared).toHaveTextContent('Shared cost');
    expect(shared).toHaveTextContent('Over plan by');
    expect(shared).toHaveTextContent('Over plan');
  });
  it('puts the footer rows after the subtotal and says them in Indonesian', () => {
    view('id');
    const rows = within(screen.getByTestId('wo-page-pva-categories')).getAllByRole('row').map((r) => r.getAttribute('data-testid'));
    expect(rows.slice(-3)).toEqual(['wo-category-subtotal', 'wo-category-commitments', 'wo-category-shared']);
    expect(screen.getByTestId('wo-category-commitments')).toHaveTextContent('Komitmen pembelian');
    expect(screen.getByTestId('wo-category-commitments')).toHaveTextContent('Belum dihitung');
    expect(screen.getByTestId('wo-category-shared')).toHaveTextContent('Biaya bersama');
  });
  it('leaves both rows out when there is no commitment and no shared cost', () => {
    view('en', { sharedPlan: undefined, sharedActual: undefined, commitmentCount: 0 });
    expect(screen.queryByTestId('wo-category-commitments')).toBeNull();
    expect(screen.queryByTestId('wo-category-shared')).toBeNull();
  });
});
