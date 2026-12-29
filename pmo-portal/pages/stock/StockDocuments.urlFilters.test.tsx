import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';

/**
 * R2 (ux/1110): the stock document kind/status filters live in the URL, so a filtered list
 * survives opening a document and pressing Back, or a refresh.
 */

const { documents } = vi.hoisted(() => ({ documents: { list: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { documents } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import StockDocuments from './StockDocuments';

const doc = (n: number) => ({
  id: `d${n}`, number: `ISS-${n}`, kind: 'issue', status: 'Posted', warehouse_id: 'w1', to_warehouse_id: null, project_id: 'p1', occurred_on: '2026-10-30', created_by: 'u1', created_at: `2026-10-30T0${n}:00:00Z`,
  warehouse: { code: 'SITE-A', name: 'Site A' }, to_warehouse: null, project: { name: 'Tower A' }, author: { full_name: 'Eka Engineer' },
});

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const renderPage = (initialEntry = '/stock/documents') => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <LocationProbe />
          <Routes>
            <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
            <Route path="*" element={<StockDocuments />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  documents.list.mockResolvedValue([doc(1)]);
});

describe('R2 — stock document filters live in the URL', () => {
  it('a refresh of ?kind=receive reopens the receives-only list with its chip and asks the server for it', async () => {
    renderPage('/stock/documents?kind=receive');
    // #3285: the kind is a chip over the URL working set, so the link itself carries the narrowing.
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();
    await vi.waitFor(() => expect(documents.list.mock.calls.at(-1)?.[0]).toMatchObject({ kind: 'receive' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?kind=receive');
  });

  it('a status in the URL filters the read, and its view pill is the selected one', async () => {
    renderPage('/stock/documents?status=Draft');
    await screen.findByText('ISS-1');
    expect(screen.getByRole('combobox', { name: 'Views' })).toHaveValue('Draft');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?status=Draft');
    expect(documents.list.mock.calls.at(-1)?.[0]).toMatchObject({ status: 'Draft' });
  });
});

/** Floor list (all-screens/floor-tests/stock-documents.md): the two items this suite did not yet cover. */
describe('floor: a listed document opens its record', () => {
  it('the document number is a keyboard-reachable link to the record, and the row is a pointer target for it', async () => {
    const user = userEvent.setup();
    renderPage();
    await screen.findByText('ISS-1');
    const number = screen.getByRole('link', { name: 'ISS-1' });
    number.focus();
    expect(number).toHaveFocus();
    expect(number).toHaveAttribute('href', '/stock/documents/d1');
    await user.click(screen.getByText('Tower A'));
    expect(await screen.findByText('document page')).toBeInTheDocument();
  });
});

describe('#2079 the stock document search lives in the URL', () => {
  it('a link reopens the search, and unknown kind and status read every document', async () => {
    documents.list.mockResolvedValue([doc(1), doc(2)]);
    renderPage('/stock/documents?q=ISS-2&kind=nonsense&status=nonsense');
    expect(await screen.findByText('ISS-2')).toBeInTheDocument();
    expect(screen.queryByText('ISS-1')).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox')).toHaveValue('ISS-2');
    expect(documents.list.mock.calls[0][0]).not.toMatchObject({ kind: 'nonsense' });
    expect(documents.list.mock.calls[0][0]).not.toMatchObject({ status: 'nonsense' });
    await userEvent.clear(screen.getByRole('searchbox'));
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    expect(screen.getByTestId('location-probe').dataset.search).not.toContain('q=');
  });
});
