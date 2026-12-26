import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { configure, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import stockEn from '@/public/locales/en/stock.json';

const { documents } = vi.hoisted(() => ({ documents: { list: vi.fn(), count: vi.fn() } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { documents } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import StockDocuments from './StockDocuments';

const doc = (n: number, over: Record<string, unknown> = {}) => ({
  id: `d${n}`, number: `ISS-${n}`, kind: 'issue', status: 'Posted', warehouse_id: 'w1', to_warehouse_id: null, project_id: 'p1', occurred_on: '2026-10-30', created_by: 'u1', created_at: `2026-10-30T0${n}:00:00Z`,
  warehouse: { code: 'SITE-A', name: 'Site A' }, to_warehouse: null, project: { name: 'Tower A' }, author: { full_name: 'Eka Engineer' }, ...over,
});

const renderPageAt = (path: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter initialEntries={[path]}><StockDocuments /></MemoryRouter></ToastProvider></QueryClientProvider>);
};

const renderPage = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><ToastProvider><MemoryRouter><StockDocuments /></MemoryRouter></ToastProvider></QueryClientProvider>);
};

// Fifty rows arrive in two drawing steps, which a slow machine does not finish within the default second.
configure({ asyncUtilTimeout: 5000 });
beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => { vi.resetAllMocks(); documents.list.mockResolvedValue([doc(1)]); documents.count.mockResolvedValue(1); });

describe('StockDocuments (AC-STK-032)', () => {
  it('AC-STK-032 loading, then a populated document with number, status, warehouse, project and author', async () => {
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    expect(screen.getAllByText('Posted').length).toBeGreaterThan(0);
    expect(screen.getByText('Tower A')).toBeInTheDocument();
    expect(screen.getByText('Eka Engineer')).toBeInTheDocument();
  });

  it('AC-OPB-006 a go-live opening lists as an opening balance, not a count', async () => {
    documents.list.mockResolvedValue([doc(1, { number: 'OPN-1', kind: 'opening', project_id: null, project: null })]);
    renderPage();
    const row = (await screen.findByText('OPN-1')).closest('tr') ?? document.body;
    expect(within(row as HTMLElement).getByText('Opening balance')).toBeInTheDocument();
  });

  it('AC-STK-032 empty and error-with-retry', async () => {
    documents.list.mockResolvedValueOnce([]);
    const { unmount } = renderPage();
    expect(await screen.findByText('No stock documents yet')).toBeInTheDocument();
    unmount();
    documents.list.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    documents.list.mockResolvedValue([doc(1)]);
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
  });

  it('a full page offers Load more and requests the next page by (created_at, id)', async () => {
    const page = Array.from({ length: 50 }, (_, i) => doc(i + 1, { id: `d${i + 1}`, number: `ISS-${i + 1}`, created_at: `2026-10-01T00:00:${String(i).padStart(2, '0')}Z` }));
    documents.count.mockResolvedValueOnce(51);
    documents.list.mockResolvedValueOnce(page);
    documents.list.mockResolvedValueOnce([doc(51, { number: 'ISS-51', occurred_on: '2026-09-30' })]);
    renderPage();
    await screen.findByText('ISS-1');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('ISS-51')).toBeInTheDocument();
    expect(documents.list.mock.calls[1][0].before).toEqual({ createdAt: page[49].created_at, id: 'd50' });
  });

  it('C8 StockDocuments.tsx:56 reports the loaded page as partial until the final page arrives', async () => {
    const page = Array.from({ length: 50 }, (_, i) => doc(i + 1, { id: `d${i + 1}`, number: `ISS-${i + 1}`, created_at: `2026-10-01T00:00:${String(i).padStart(2, '0')}Z` }));
    documents.count.mockResolvedValueOnce(51);
    documents.list.mockResolvedValueOnce(page);
    documents.list.mockResolvedValueOnce([doc(51, { number: 'ISS-51', occurred_on: '2026-09-30' })]);
    renderPage();
    await screen.findByText('ISS-1');

    // The count is asked once the first page is known to be full, so the total arrives a beat after the list.
    expect((await screen.findAllByText('Showing 1 to 50 of 51')).length).toBeGreaterThan(0);
    expect(documents.count).toHaveBeenCalledWith({});
    expect(screen.queryByText('Documents 50')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('ISS-51')).toBeInTheDocument();
    expect(screen.getAllByText('Showing 51 to 51 of 51').length).toBeGreaterThan(0);
  });

  it('the kind chip reaches the list call (#3285: filters are chips and pills on the list block)', async () => {
    // The URL is the working set: a chip writes this key, so a link that carries it narrows the same list.
    renderPageAt('/stock/documents?kind=receive');
    await screen.findByText('ISS-1');
    await vi.waitFor(() => expect(documents.list.mock.calls.at(-1)?.[0]).toMatchObject({ kind: 'receive' }));
    // The chip builder is the one control, and it shows the active chip.
    expect(screen.getByRole('button', { name: /^Add filter$/ })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();
  });

  it('the register reads newest movement first, and same-day documents by number', async () => {
    documents.list.mockResolvedValue([
      doc(1, { number: 'STK-10', occurred_on: '2026-10-01', created_at: '2026-10-05T00:00:00Z' }),
      doc(2, { number: 'STK-9', occurred_on: '2026-10-22', created_at: '2026-10-22T00:00:00Z' }),
      doc(3, { number: 'STK-2', occurred_on: '2026-10-22', created_at: '2026-10-22T01:00:00Z' }),
    ]);
    renderPage();
    await screen.findByText('STK-9');
    const table = screen.getByRole('table');
    expect(within(table).getAllByRole('link').map((link) => link.textContent)).toEqual(['STK-9', 'STK-2', 'STK-10']);
  });

  it('C1 a failed next page says so, and its Retry fetches that page', async () => {
    const page = Array.from({ length: 50 }, (_, i) => doc(i + 1, { id: `d${i + 1}`, number: `ISS-${i + 1}`, created_at: `2026-10-01T00:00:${String(i).padStart(2, '0')}Z` }));
    documents.count.mockResolvedValueOnce(51);
    documents.list.mockResolvedValueOnce(page);
    documents.list.mockRejectedValueOnce(new AppError('boom'));
    documents.list.mockResolvedValueOnce([doc(51, { number: 'ISS-51', occurred_on: '2026-09-30' })]);
    renderPage();
    await screen.findByText('ISS-1');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('More documents could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('ISS-51')).toBeInTheDocument();
  });
});

it("keeps documents visible and offers retry when their count fails", async () => {
  const page = Array.from({ length: 50 }, (_, i) => doc(i + 1, { id: `d${i + 1}`, number: `ISS-${i + 1}`, created_at: `2026-10-01T00:00:${String(i).padStart(2, '0')}Z` }));
  documents.list.mockResolvedValue(page);
  documents.count.mockRejectedValueOnce(new Error("offline"));
  renderPage();
  // The 50-row block renders before the count settles; the retry shows up a moment later on a loaded box.
  expect(await screen.findByRole("button", {name: /retry/i}, { timeout: 5000 })).toBeInTheDocument();
  expect(await screen.findByText("ISS-1")).toBeInTheDocument();
});

it('1201 a first page that is not full is the whole set: its length is the total and no count read starts', async () => {
  documents.list.mockResolvedValue([doc(1), doc(2), doc(3)]);
  renderPage();
  expect(await screen.findByText('ISS-1')).toBeInTheDocument();
  expect(await screen.findByText('ISS-3')).toBeInTheDocument();
  expect(documents.count).not.toHaveBeenCalled();
  expect(screen.queryByText('Document count unavailable')).not.toBeInTheDocument();
});

describe('R7 a search with no loaded matches while more pages exist', () => {
  const fullPage = () => Array.from({ length: 50 }, (_, i) => doc(i + 1, { id: `d${i + 1}`, number: `ISS-${i + 1}`, created_at: `2026-10-01T00:00:${String(i).padStart(2, '0')}Z` }));
  const search = async (text: string) => { await userEvent.type(await screen.findByRole('searchbox'), text); };

  it('says no match so far, not a final no-match, and keeps the next-page control', async () => {
    documents.count.mockResolvedValue(51);
    documents.list.mockResolvedValueOnce(fullPage());
    documents.list.mockResolvedValueOnce([doc(51, { number: 'ZZZ-51', occurred_on: '2026-09-30' })]);
    renderPage();
    await screen.findByText('ISS-1');
    await search('ZZZ');
    expect(await screen.findByText('No matches in the documents loaded so far')).toBeInTheDocument();
    expect(screen.queryByText('No documents match')).not.toBeInTheDocument();
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('50 documents loaded, more available');
    expect(screen.queryByText(/Showing 0/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('ZZZ-51')).toBeInTheDocument();
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 result');
    expect(screen.queryByText(/of 51/)).toBeNull();
    expect(screen.queryByText('No matches in the documents loaded so far')).not.toBeInTheDocument();
  });

  it('after the last page, no match is final', async () => {
    documents.count.mockResolvedValue(51);
    documents.list.mockResolvedValueOnce(fullPage());
    documents.list.mockResolvedValueOnce([doc(51, { number: 'ISS-51', occurred_on: '2026-09-30' })]);
    renderPage();
    await screen.findByText('ISS-1');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await screen.findByText('ISS-51');
    await search('ZZZ');
    expect(await screen.findByText('No documents match')).toBeInTheDocument();
    expect(screen.queryByText('No matches in the documents loaded so far')).not.toBeInTheDocument();
  });

  it('a failed count shows no total or range with the provisional wording', async () => {
    documents.count.mockRejectedValue(new Error('offline'));
    documents.list.mockResolvedValue(fullPage());
    renderPage();
    await screen.findByText('ISS-1');
    await search('ZZZ');
    expect(await screen.findByText('No matches in the documents loaded so far')).toBeInTheDocument();
    expect(screen.queryByText(/Showing 0/)).not.toBeInTheDocument();
    expect(screen.getByText('Document count unavailable')).toBeInTheDocument();
  });

  it('a genuinely empty register still says there are no documents', async () => {
    documents.list.mockResolvedValue([]);
    renderPage();
    expect(await screen.findByText('No stock documents yet')).toBeInTheDocument();
  });
});
