import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import en from '../../../public/locales/en/stock.json';
import id from '../../../public/locales/id/stock.json';
import { AuthContext, type AuthContextValue } from '@/src/auth/AuthContext';

const h = vi.hoisted(() => ({ openCount: vi.fn(), openCounts: vi.fn(), ownership: { value: 'pmo' as 'pmo' | 'external' | 'unknown' } }));
vi.mock('@/src/lib/repositories/workOrderMaterialAlerts', () => ({ workOrderMaterialAlertsRepository: { openCount: h.openCount, openCounts: h.openCounts } }));
vi.mock('@/src/lib/adapterSeam/ownershipCache', () => ({
  isOwnershipCacheSynced: () => h.ownership.value !== 'unknown',
  routeDomainWrite: () => h.ownership.value,
  subscribeOwnershipCache: () => () => undefined,
}));

import { WorkOrderAheadBadge, WorkOrderAlertCountsProvider } from './WorkOrderAheadBadge';

const auth = { currentUser: { org_id: 'org1' } } as unknown as AuthContextValue;
async function mount(lng: 'en' | 'id', count: number, onOpen = vi.fn()) {
  h.openCount.mockResolvedValue({ workOrderId: 'wo1', itemCount: count });
  const inst = i18n.createInstance();
  await inst.use(initReactI18next).init({ lng, fallbackLng: 'en', ns: ['stock'], defaultNS: 'stock', resources: { en: { stock: en }, id: { stock: id } }, interpolation: { escapeValue: false } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(<AuthContext.Provider value={auth}><QueryClientProvider client={client}><I18nextProvider i18n={inst}><WorkOrderAheadBadge workOrderId="wo1" onOpen={onOpen} /></I18nextProvider></QueryClientProvider></AuthContext.Provider>);
  return { view, onOpen };
}
beforeEach(() => { h.openCount.mockReset(); h.openCounts.mockReset(); h.ownership.value = 'pmo'; });

describe('WorkOrderAheadBadge', () => {
  it('AC-MVP-011 open alerts show the count in English, and pressing it opens the stock section', async () => {
    const { onOpen } = await mount('en', 2);
    const badge = await screen.findByTestId('wo-ahead-badge-wo1');
    expect(badge.textContent).toBe('2 items ahead of progress');
    fireEvent.click(badge);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('AC-MVP-011 the same in Bahasa Indonesia', async () => {
    await mount('id', 1);
    expect((await screen.findByTestId('wo-ahead-badge-wo1')).textContent).toBe('1 barang melebihi progres');
  });

  it('AC-MVP-011 no open alert: the card header gains nothing', async () => {
    const { view } = await mount('en', 0);
    await new Promise((r) => setTimeout(r, 20));
    expect(view.container.textContent).toBe('');
  });

  it('AC-MVP-011 inventory connected to another system: nothing shows and nothing is read', async () => {
    h.ownership.value = 'external';
    const { view } = await mount('en', 3);
    await new Promise((r) => setTimeout(r, 20));
    expect(view.container.textContent).toBe('');
    expect(h.openCount).not.toHaveBeenCalled();
  });

  it('AC-MVP-011 on the work-order page it links to the project\'s work-order tab', async () => {
    h.openCount.mockResolvedValue({ workOrderId: 'wo1', itemCount: 1 });
    const inst = i18n.createInstance();
    await inst.use(initReactI18next).init({ lng: 'en', fallbackLng: 'en', ns: ['stock'], defaultNS: 'stock', resources: { en: { stock: en } }, interpolation: { escapeValue: false } });
    render(<MemoryRouter><AuthContext.Provider value={auth}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><I18nextProvider i18n={inst}>
      <WorkOrderAheadBadge workOrderId="wo1" href="/projects/p1/work-orders" /></I18nextProvider></QueryClientProvider></AuthContext.Provider></MemoryRouter>);
    const link = await screen.findByTestId('wo-ahead-badge-wo1');
    expect(link.getAttribute('href')).toBe('/projects/p1/work-orders');
  });

  it('#3249 a caller that already holds the count passes it, and no read is made', async () => {
    const inst = i18n.createInstance();
    await inst.use(initReactI18next).init({ lng: 'en', fallbackLng: 'en', ns: ['stock'], defaultNS: 'stock', resources: { en: { stock: en } }, interpolation: { escapeValue: false } });
    render(<MemoryRouter><AuthContext.Provider value={auth}><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><I18nextProvider i18n={inst}>
      <WorkOrderAheadBadge workOrderId="wo1" alertCount={2} href="/projects/p1/work-orders" /></I18nextProvider></QueryClientProvider></AuthContext.Provider></MemoryRouter>);
    expect(screen.getByTestId('wo-ahead-badge-wo1').textContent).toBe('2 items ahead of progress');
    expect(h.openCount).not.toHaveBeenCalled();
  });

  it('AC-MVP-011 outside the app providers it renders nothing and reads nothing', () => {
    const { container } = render(<WorkOrderAheadBadge workOrderId="wo1" onOpen={() => undefined} />);
    expect(container.textContent).toBe('');
    expect(h.openCount).not.toHaveBeenCalled();
  });

  it('AC-1128-001 many cards under one provider make one batched read, not one request per card', async () => {
    h.openCounts.mockResolvedValue({ wo1: 2, wo2: 0, wo3: 1 });
    const inst = i18n.createInstance();
    await inst.use(initReactI18next).init({ lng: 'en', fallbackLng: 'en', ns: ['stock'], defaultNS: 'stock', resources: { en: { stock: en } }, interpolation: { escapeValue: false } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<AuthContext.Provider value={auth}><QueryClientProvider client={client}><I18nextProvider i18n={inst}>
      <WorkOrderAlertCountsProvider workOrderIds={['wo1', 'wo2', 'wo3']}>
        <WorkOrderAheadBadge workOrderId="wo1" /><WorkOrderAheadBadge workOrderId="wo2" /><WorkOrderAheadBadge workOrderId="wo3" />
      </WorkOrderAlertCountsProvider>
    </I18nextProvider></QueryClientProvider></AuthContext.Provider>);
    expect((await screen.findByTestId('wo-ahead-badge-wo1')).textContent).toBe('2 items ahead of progress');
    expect((await screen.findByTestId('wo-ahead-badge-wo3')).textContent).toBe('1 item ahead of progress');
    expect(screen.queryByTestId('wo-ahead-badge-wo2')).toBeNull();
    expect(h.openCounts).toHaveBeenCalledTimes(1);
    expect(h.openCounts).toHaveBeenCalledWith(['wo1', 'wo2', 'wo3']);
    expect(h.openCount).not.toHaveBeenCalled();
  });

  it('AC-1128-001 inventory connected to another system: the batched read is not made either', async () => {
    h.ownership.value = 'external';
    const inst = i18n.createInstance();
    await inst.use(initReactI18next).init({ lng: 'en', fallbackLng: 'en', ns: ['stock'], defaultNS: 'stock', resources: { en: { stock: en } }, interpolation: { escapeValue: false } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(<AuthContext.Provider value={auth}><QueryClientProvider client={client}><I18nextProvider i18n={inst}>
      <WorkOrderAlertCountsProvider workOrderIds={['wo1']}><WorkOrderAheadBadge workOrderId="wo1" /></WorkOrderAlertCountsProvider>
    </I18nextProvider></QueryClientProvider></AuthContext.Provider>);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.openCounts).not.toHaveBeenCalled();
    expect(h.openCount).not.toHaveBeenCalled();
  });
});
