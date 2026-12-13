import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const { master, reports, consumption } = vi.hoisted(() => ({ master: { listKeepers: vi.fn(), listMyDefaultKept: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn() }, reports: { ledgerPage: vi.fn() }, consumption: { report: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reports, consumption } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role } }) }));
let role: Role = 'Engineer';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: role, effectiveRole: role }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import MaterialsTab from './MaterialsTab';

const renderTab = (r: Role) => {
  role = r;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><MaterialsTab projectId="p1" /></MemoryRouter></ToastProvider></QueryClientProvider>);
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  master.listItems.mockResolvedValue([]); master.listWarehouses.mockResolvedValue([]);
  master.listMyDefaultKept.mockResolvedValue([]);
  reports.ledgerPage.mockResolvedValue({ rows: [], nextBeforeSeq: null });
  consumption.report.mockResolvedValue({ from: 'a', to: 'b', months: [], allowances: [], unplanned: [] });
});

describe('Project Materials tab', () => {
  it('shows the Admin issue action without reading keeper lists', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderTab('Admin');
    expect(await screen.findByRole('link', { name: /Issue material/ })).toBeInTheDocument();
    await screen.findByText('No material issued to this project in these months');
    expect(master.listKeepers).not.toHaveBeenCalled();
    expect(master.listMyDefaultKept).not.toHaveBeenCalled();
  });
  it('puts consumption, movements and the issue action in one record section', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderTab('Admin');
    const region = await screen.findByRole('region', { name: 'Materials' });
    expect(region).toContainElement(screen.getByRole('heading', { name: 'Consumption' }));
    expect(region).toContainElement(screen.getByRole('heading', { name: 'Movements' }));
    expect(region).toContainElement(screen.getByRole('link', { name: /Issue material/ }));
  });
  it('starts consumption before the movement ledger on a cold opening', async () => {
    master.listKeepers.mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const page = (ready: boolean) => <QueryClientProvider client={qc}><ToastProvider><MemoryRouter>
      <AfterFirstDataContext.Provider value={ready}><MaterialsTab projectId="p1" /></AfterFirstDataContext.Provider>
    </MemoryRouter></ToastProvider></QueryClientProvider>;
    const view = render(page(false));
    expect(await screen.findByText('No material issued to this project in these months')).toBeInTheDocument();
    expect(consumption.report).toHaveBeenCalled();
    expect(reports.ledgerPage).not.toHaveBeenCalled();
    view.rerender(page(true));
    expect(await screen.findByText('Nothing posted yet')).toBeInTheDocument();
    expect(reports.ledgerPage).toHaveBeenCalled();
  });
  it('starts the movement reads only when the ledger approaches the viewport', async () => {
    let notify: IntersectionObserverCallback | undefined;
    class Observer {
      constructor(callback: IntersectionObserverCallback) { notify = callback; }
      observe() {}
      disconnect() {}
      unobserve() {}
      takeRecords() { return []; }
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    try {
      master.listKeepers.mockResolvedValue([]);
      renderTab('Admin');
      expect(await screen.findByText('No material issued to this project in these months')).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Movements' })).toBeInTheDocument();
      expect(reports.ledgerPage).not.toHaveBeenCalled();
      act(() => notify?.([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver));
      expect(await screen.findByText('Nothing posted yet')).toBeInTheDocument();
      expect(reports.ledgerPage).toHaveBeenCalledOnce();
    } finally { vi.unstubAllGlobals(); }
  });
  it('T8 renders inside the list page template with the issue action in its header', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderTab('Admin');
    const header = await screen.findByTestId('list-page-header');
    expect(header).toHaveTextContent('Materials');
    expect(header).toContainElement(await screen.findByRole('link', { name: /Issue material/ }));
  });

  it('FR-STK-041 the embedded trace requests this project', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderTab('Admin');
    await screen.findByText('Nothing posted yet');
    expect(reports.ledgerPage.mock.calls[0][0]).toMatchObject({ projectId: 'p1' });
  });

  it('FR-STK-064 Issue material shows for a keeper and Admin, links to the issue form with the project, and is absent for a non-keeper', async () => {
    master.listKeepers.mockResolvedValue([]);
    const a = renderTab('Admin');
    const issue = await screen.findByRole('link', { name: /Issue material/ });
    expect(issue).toHaveAttribute('href', '/stock/new/issue?project=p1');
    // One tab stop (#2077): the link is the control; no button nested inside it.
    expect(issue.querySelector('button')).toBeNull();
    a.unmount();
    renderTab('Engineer');
    await screen.findByText('Nothing posted yet');
    expect(screen.queryByRole('link', { name: /Issue material/ })).not.toBeInTheDocument();
  });

  it('FR-STK-064 an Engineer who keeps a warehouse sees Issue material', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    renderTab('Engineer');
    expect(await screen.findByRole('link', { name: /Issue material/ })).toBeInTheDocument();
  });

  it('FR-STK-045 the tab leads with the consumption report for this project, above the trace', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderTab('Engineer');
    expect(await screen.findByText('No material issued to this project in these months')).toBeInTheDocument();
    expect(consumption.report.mock.calls[0][0]).toBe('p1');
    const report = screen.getByRole('heading', { name: 'Consumption' });
    const trace = screen.getByRole('heading', { name: 'Movements' });
    expect(report.compareDocumentPosition(trace) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
