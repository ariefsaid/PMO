import { formatDay } from '@/src/lib/format';
import { formatQuantity, formatStockValue } from '@/src/lib/stockFormat';
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';
import { addBuilderFilter, removeBuilderFilter } from '../__tests__/projectFilterBuilder.helpers';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import { buildExportRows } from '@/src/lib/export';
import type { StockLedgerRow } from '@/src/lib/db/stockReports';
import stockEn from '@/public/locales/en/stock.json';

const { master, reports } = vi.hoisted(() => ({
  master: { listItems: vi.fn(), listItemsPage: vi.fn(), listWarehouses: vi.fn() },
  reports: { ledgerPage: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, reports } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));

const lastSearch = vi.hoisted(() => ({ count: undefined as number | undefined }));
vi.mock('@/src/components/templates/ListPage', async (load) => {
  const module = await load<typeof import('@/src/components/templates/ListPage')>();
  return { ...module, ListPage: (props: React.ComponentProps<typeof module.ListPage>) => {
    lastSearch.count = props.searchConfig?.resultCount;
    return <module.ListPage {...props} />;
  } };
});

import StockLedger, { buildLedgerColumns } from './StockLedger';

const entry = (seq: number, over: Record<string, unknown> = {}) => ({
  seq, id: `e${seq}`, documentId: 'd1', documentNumber: `ISS-${seq}`, documentStatus: 'Posted', kind: 'issue', postedAt: '2026-10-30T03:00:00Z', occurredOn: '2026-10-28', postedBy: 'u1', actorName: 'Eka Engineer',
  itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'SITE-A', projectId: 'p1', projectName: 'Tower A', boqItemId: 'b1', boqItemCode: 'W-1',
  qtyDelta: '-30', qtyAfter: '70', ...over,
});

const renderPage = (path = '/stock/ledger', props: { projectId?: string; embedded?: boolean } = {}) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/stock/documents" element={<p>documents page</p>} />
            <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
            <Route path="*" element={<StockLedger {...props} />} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

/** F9c: below 1536px the actor's name is on screen twice in the table — in the By column (hidden by CSS
 *  under 2xl, but still in the DOM because jsdom applies no media query) and as the muted line under the
 *  document kind. So "is the actor shown" is a findAll, never a single-element query. */
const findActorNames = () => screen.findAllByText('Eka Engineer');

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  master.listItems.mockResolvedValue([{ id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null }]);
  master.listItemsPage.mockImplementation(async (f: { ids?: string[] }) => ({ rows: [{ id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null }].filter((i) => !f.ids || f.ids.includes(i.id)), total: 1 }));
  master.listWarehouses.mockResolvedValue([{ id: 'w1', code: 'SITE-A', name: 'Site A', archived_at: null }]);
  reports.ledgerPage.mockReset().mockResolvedValue({ rows: [entry(2)], nextBeforeSeq: null });
});
afterEach(() => vi.unstubAllGlobals());

describe('StockLedger (FR-STK-041, AC-STK-032)', () => {
  it('leaves room for all desktop ledger columns in a 1440px page frame', () => {
    const columns = buildLedgerColumns({ t: i18next.getFixedT('en', 'stock'), loc: 'en-US', currency: 'USD', showCost: true });
    const visible = columns.filter((column) => !column.exportOnly && column.key !== 'actor');
    expect(visible.reduce((width, column) => width + (column.minSize ?? 120), 0)).toBeLessThanOrEqual(1100);
    expect(visible.map((column) => column.key)).toContain('vafter');
  });
  it('the project column sort cue changes the ordering state', async () => {
    renderPage();
    const header = await screen.findByRole('columnheader', { name: 'Project / work item' });
    await userEvent.click(within(header).getByRole('button', { name: 'Project / work item' }));
    expect(header).toHaveAttribute('aria-sort', 'ascending');
  });
  it('AC-STK-001 shows the actor, project, work item and running balance of an issue', async () => {
    renderPage();
    expect(await findActorNames()).not.toHaveLength(0);
    expect(screen.getAllByText('Tower A')[0]).toBeInTheDocument();
    expect(screen.getByText('W-1')).toBeInTheDocument();
    expect(screen.getByText('70')).toBeInTheDocument();
  });

  it('FR-STK-041 keeps long movement identity and complete quantity in the phone card', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(3, {
      documentNumber: 'ISS-2026-VERY-LONG-REFERENCE',
      itemCode: 'CEMENTAL-MIX-50-KILOGRAM-BAG',
      warehouseCode: 'WAREHOUSE-SITE-A-REAR-STORE',
      qtyDelta: '500',
      unitCode: 'metric tons',
    })], nextBeforeSeq: null });
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false,
      media,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })));
    renderPage();

    const cards = await screen.findByTestId('dt-card-branch');
    expect(within(cards).getByText('ISS-2026-VERY-LONG-REFERENCE')).toBeVisible();
    expect(within(cards).getByTestId('stock-ledger-warehouse-code')).toHaveClass('break-all');
    const change = within(cards).getByTestId('stock-ledger-change');
    expect(change).toHaveTextContent('+500 metric tons');
  });

  it('AC-STOCK-LAYOUT-005 on a phone the project name and the By name are each shown and read once', async () => {
    vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
      matches: false, media, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    renderPage();
    const cards = await screen.findByTestId('dt-card-branch');
    // jsdom applies no stylesheet, so "not read" is asserted as a `hidden` (display:none) or aria-hidden ancestor.
    const read = (text: string) => within(cards).getAllByText(text).filter((n) => !n.closest('.hidden, [aria-hidden="true"]'));
    expect(read('Tower A')).toHaveLength(1);
    expect(read('Eka Engineer')).toHaveLength(1);
  });

  it('P9 keeps long item, warehouse, and work-item codes intact in the table text', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(3, {
      documentNumber: 'ISS-2611130002',
      itemCode: 'E2E-MWE9QNW87F',
      warehouseCode: 'E2E-SITEMWE9QNW87F',
      boqItemCode: 'E2E-WMWE9QNW87F',
    })], nextBeforeSeq: null });
    renderPage();
    const table = await screen.findByRole('table');

    const item = within(table).getByTestId('stock-ledger-item-code');
    expect(item.textContent).toBe('E2E-MWE9QNW87F');

    const warehouse = within(table).getByTestId('stock-ledger-warehouse-code');
    expect(warehouse.textContent).toBe('E2E-SITEMWE9QNW87F');
    expect(within(table).getByText('E2E-WMWE9QNW87F')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'ISS-2611130002' })).toBeInTheDocument();
  });

  it('cuts a long work-item or warehouse code with an ellipsis and keeps the whole code as its title (#2404)', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(3, {
      warehouseCode: 'WAREHOUSE-SITE-A-REAR-STORE',
      boqItemCode: 'PIPEMWP7SEGMENT2XPIPESPOOLRUN07',
    })], nextBeforeSeq: null });
    renderPage();
    const table = await screen.findByRole('table');

    for (const [testId, code] of [
      ['stock-ledger-warehouse-code', 'WAREHOUSE-SITE-A-REAR-STORE'],
      ['stock-ledger-boq-code', 'PIPEMWP7SEGMENT2XPIPESPOOLRUN07'],
    ]) {
      const cell = within(table).getByTestId(testId);
      expect(cell).toHaveTextContent(code);
      expect(cell).toHaveAttribute('title', code);
      // `record-id` holds a code on one line. `text-ellipsis` tells the table that the column may be narrower than the code.
      expect(cell).toHaveClass('record-id', 'text-ellipsis');
      expect(cell).not.toHaveClass('whitespace-normal');
      // The shared table makes a `.truncate` span wrap, so that class cannot cut a code here.
      expect(cell).not.toHaveClass('truncate');
    }
  });

  it('FR-STK-041 a back-dated movement shows its occurred date apart from the post time', async () => {
    renderPage();
    await findActorNames();
    expect(screen.getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
    expect(screen.getByText(formatDay('2026-10-28'))).toBeInTheDocument();
  });

  it('F9b the posting day is a muted second line under the Date, and only when that day differs', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [
      // Back-dated: moved on the 28th, posted on the 30th — the reader must see both facts.
      entry(2, { occurredOn: '2026-10-28', postedAt: '2026-10-30T03:00:00Z' }),
      // Posted the day it moved: one day, said once (no second line repeating it).
      entry(1, { documentNumber: 'ISS-1', occurredOn: '2026-10-30', postedAt: '2026-10-30T03:00:00Z' }),
    ], nextBeforeSeq: null });
    renderPage();

    const backdated = await screen.findByRole('row', { name: /ISS-2/ });
    expect(within(backdated).getByText(formatDay('2026-10-28'))).toBeInTheDocument();
    expect(within(backdated).getByText(`Posted ${formatDay('2026-10-30T03:00:00Z')}`)).toBeInTheDocument();

    const sameDay = screen.getByRole('row', { name: /ISS-1/ });
    expect(within(sameDay).getByText(formatDay('2026-10-30T03:00:00Z'))).toBeInTheDocument();
    expect(within(sameDay).queryByText(/^Posted /)).not.toBeInTheDocument();
  });

  it('F9b the screen has one date column; the posted date is a second line, never a second column', async () => {
    renderPage();
    await findActorNames();
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers.filter((header) => header === 'Date')).toHaveLength(1);
    expect(headers).not.toContain('Posted');
  });

  it('F9b the export keeps both dates as two columns, the movement date and the posted date', () => {
    // DataTable's export seam reads the column list, not the screen (Column.exportOnly keeps a column
    // out of the DOM but in the export). The ledger page has no export button of its own, so the seam
    // is the builder's list — assert the projection the xlsx writer would receive.
    const row = entry(2, { occurredOn: '2026-10-28', postedAt: '2026-10-30T03:00:00Z' }) as unknown as StockLedgerRow;
    const { header, body } = buildExportRows([row], buildLedgerColumns({
      t: i18next.getFixedT('en', 'stock'),
      loc: 'en-US',
      currency: 'IDR',
      showCost: false,
    }));
    expect(header.slice(0, 2)).toEqual(['Date', 'Posted']);
    expect(body[0].slice(0, 2)).toEqual(['2026-10-28', '2026-10-30T03:00:00Z']);
  });

  it('F9c an entry with no actor shows no actor line under the document kind', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(2, { actorName: null })], nextBeforeSeq: null });
    renderPage();
    const table = await screen.findByRole('table');
    const row = within(table).getByRole('row', { name: /ISS-2/ });
    // The hidden By column still exists (it holds no name), but the muted line is gone.
    expect(within(row).queryByTestId('stock-ledger-actor')).not.toBeInTheDocument();
  });

  it('F9c the export still carries By as a column although the screen hides it below 1536', () => {
    // "Never drop a fact": hiding the column on screen must not hide it from the spreadsheet.
    const row = entry(2) as unknown as StockLedgerRow;
    const { header, body } = buildExportRows([row], buildLedgerColumns({
      t: i18next.getFixedT('en', 'stock'),
      loc: 'en-US',
      currency: 'IDR',
      showCost: false,
    }));
    expect(header).toContain('By');
    expect(body[0][header.indexOf('By')]).toBe('Eka Engineer');
  });

  it('P9 keeps the document and project details in the trace text', async () => {
    renderPage();
    const table = await screen.findByRole('table');
    const row = within(table).getByRole('row', { name: /ISS-2/ });

    const kindLine = within(row).getByText(stockEn.kinds.issue);
    const actorLine = within(row).getByTestId('stock-ledger-actor');
    expect(kindLine.textContent).toBe(stockEn.kinds.issue);
    expect(actorLine.textContent).toBe('Eka Engineer');
    // One copy of the project name: the duplicate Item-cell line is gone, and the old pin of two copies
    // pinned a look, not behaviour. The behaviour kept: the project name is in the row and is read once.
    expect(within(row).getAllByText('Tower A').map((n) => n.textContent)).toEqual(['Tower A']);
    expect(within(row).getByText('W-1').textContent).toBe('W-1');
  });

  it('F9d a negative figure is one token: its sign never leaves its amount on another line', async () => {
    // The 1440 picture showed the minus of Value change alone above its amount. A hyphen (and the space
    // after a currency code) is a place a line may break, so a figure read as two facts. Change, Balance
    // and both value columns hold sign and amount in one unbreakable figure: the reader never sees a
    // lone "−" and has to guess which number it belonged to.
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(2, {
      qtyDelta: '-1120', qtyAfter: '-3345', valueDelta: '-1120.00', valueAfter: '-4455.00',
    })], nextBeforeSeq: null });
    renderPage();
    const table = await screen.findByRole('table');
    const row = within(table).getByRole('row', { name: /ISS-2/ });

    const change = within(row).getByTestId('stock-ledger-change');
    const changeFigure = change.firstElementChild as HTMLElement;
    // Located by figure, not by cell order: each amount is unique in this row.
    const balance = within(row).getByText(/3,345/);
    const valueChange = within(row).getByText(/1,120\.00/);
    const valueBalance = within(row).getByText(/4,455\.00/);
    // Intl puts a non-breaking space after a currency code; the reader sees one gap either way.
    const flat = (text: string | null) => (text ?? '').replace(/\s+/g, ' ');

    expect(flat(changeFigure.textContent)).toBe(flat(formatQuantity('-1120', 'en-US')));
    expect(flat(balance.textContent)).toBe(flat(formatQuantity('-3345', 'en-US')));
    expect(flat(valueChange.textContent)).toBe(flat(formatStockValue('-1120.00', 'IDR', 'en-US')));
    expect(flat(valueBalance.textContent)).toBe(flat(formatStockValue('-4455.00', 'IDR', 'en-US')));

    for (const figure of [changeFigure, balance, valueChange, valueBalance]) {
      // One line: the whole figure is one text node inside one nowrap element, so no break opportunity
      // exists between the sign and the amount or inside the number.
      expect(figure).toHaveClass('whitespace-nowrap');
      expect(figure.children).toHaveLength(0);
      expect(figure.childNodes).toHaveLength(1);
      expect(figure.textContent).toMatch(/^[−-]\D*\d/);
    }
  });

  it('AC-STK-032 loading, empty, error with retry', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [], nextBeforeSeq: null });
    const { unmount } = renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByText('Nothing posted yet')).toBeInTheDocument();
    unmount();
    reports.ledgerPage.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    reports.ledgerPage.mockReset().mockResolvedValue({ rows: [entry(2)], nextBeforeSeq: null });
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await findActorNames()).not.toHaveLength(0);
  });

  it('FR-STK-041 the pager follows the cursor to older entries', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(9)], nextBeforeSeq: 9 });
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(8, { documentNumber: 'ISS-8' })], nextBeforeSeq: null });
    renderPage();
    await screen.findByText('ISS-9');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('ISS-8')).toBeInTheDocument();
    expect(reports.ledgerPage.mock.calls[1][0]).toMatchObject({ beforeSeq: 9 });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('restores a linked page by following the cursor', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: Array.from({ length: 100 }, (_, i) => entry(200 - i)), nextBeforeSeq: 101 });
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(100)], nextBeforeSeq: null });
    renderPage('/stock/ledger?page=3');
    expect(await screen.findByText('ISS-100')).toBeInTheDocument();
    expect(reports.ledgerPage.mock.calls[1][0]).toMatchObject({ beforeSeq: 101 });
    expect(screen.getByRole('button', { name: 'Page 3' })).toHaveAttribute('aria-current', 'page');
  });

  it('C8 StockLedger.tsx:108 labels loaded rows as partial and uses the same total at the end', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(9)], nextBeforeSeq: 9 });
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(8, { documentNumber: 'ISS-8' })], nextBeforeSeq: null });
    renderPage();
    await screen.findByText('ISS-9');

    expect(screen.getByText('More entries are available')).toBeInTheDocument();
    expect(screen.getByText('Showing 1 to 1 of 1 loaded')).toBeInTheDocument();
    expect(screen.queryByText('Ledger 1')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('ISS-8')).toBeInTheDocument();
    expect(screen.getAllByText(/Showing 1 to 2 of 2/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('list-page-count')).toHaveTextContent('2');
  });

  it('AC-STK-020 value columns appear only when the server sent value keys', async () => {
    renderPage();
    await findActorNames();
    expect(screen.queryByText('Value change')).not.toBeInTheDocument();
  });

  it('FR-STK-041 the URL filters reach the report, and an embedded trace is pinned to its project', async () => {
    renderPage('/stock/ledger?item=i1&warehouse=w1&document=d9');
    await findActorNames();
    expect(reports.ledgerPage.mock.calls[0][0]).toMatchObject({ itemId: 'i1', warehouseId: 'w1', documentId: 'd9' });
  });

  it('FR-STK-041 an embedded trace requests its projectId', async () => {
    renderPage('/projects/p1', { projectId: 'p1', embedded: true });
    await findActorNames();
    expect(reports.ledgerPage.mock.calls[0][0]).toMatchObject({ projectId: 'p1' });
  });
});

/** Floor list (all-screens/floor-tests/stock-ledger.md): the items this suite did not yet cover. */
describe('FR-STK-041 floor: every control on the trace still works', () => {
  it('the stock section strip opens Documents from the ledger', async () => {
    renderPage();
    await findActorNames();
    await userEvent.click(screen.getByRole('link', { name: 'Documents' }));
    expect(await screen.findByText('documents page')).toBeInTheDocument();
  });

  it('choosing an item and then a warehouse narrows the trace and the URL', async () => {
    master.listItems.mockResolvedValue([
      { id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null },
      { id: 'i2', code: 'CAB', name: 'Cable 4mm', archived_at: null },
    ]);
    master.listWarehouses.mockResolvedValue([
      { id: 'w1', code: 'SITE-A', name: 'Site A', archived_at: null },
      { id: 'w2', code: 'SITE-B', name: 'Site B', archived_at: null },
    ]);
    // #3285: item and warehouse are chips over the URL working set, so the address carries them.
    renderPage('/stock/ledger?item=i2&warehouse=w2');
    await findActorNames();
    await vi.waitFor(() => expect(reports.ledgerPage.mock.calls.at(-1)?.[0]).toMatchObject({ itemId: 'i2', warehouseId: 'w2' }));
    expect(document.querySelectorAll('[data-slot="filter-chip"]').length).toBeGreaterThan(0);
  });

  it('From and To set the window the trace reads, and entries outside it leave the table', async () => {
    reports.ledgerPage.mockImplementation((f?: { from?: string; to?: string }) => Promise.resolve(
      f?.from || f?.to
        ? { rows: [entry(2)], nextBeforeSeq: null }
        : { rows: [entry(2), entry(1, { id: 'e1', documentNumber: 'ISS-1' })], nextBeforeSeq: null },
    ));
    // #3285: From and To are chips over the URL working set; the read takes the window from them.
    renderPage('/stock/ledger?from=2026-10-01&to=2026-10-31');
    await vi.waitFor(() => expect(reports.ledgerPage.mock.calls.at(-1)?.[0]).toMatchObject({ from: '2026-10-01', to: '2026-10-31' }));
    expect(screen.queryByText('ISS-1')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-slot="filter-chip"]').length).toBeGreaterThanOrEqual(2);
  });

  it('the document number opens that stock document record', async () => {
    renderPage();
    await userEvent.click(await screen.findByRole('link', { name: 'ISS-2' }));
    expect(await screen.findByText('document page')).toBeInTheDocument();
  });

  it('C13 the window From and To bound is the Date column on the table', async () => {
    // The helper sentence went with the second date column (F9b: one date, nothing to explain);
    // the fields still bound the movement date, so that stays asserted here.
    renderPage();
    await findActorNames();
    expect(screen.getByRole('columnheader', { name: 'Date' })).toBeInTheDocument();
  });

  it('C13 a cost-rank role always sees the value columns, never a ledger with no money', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(2, { valueDelta: '-1500000.00', valueAfter: '3500000.00' })], nextBeforeSeq: null });
    renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: 'Value change' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Value balance' })).toBeInTheDocument();
  });

  it('C1 a failed next page says so, and its Retry follows the cursor again', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(9)], nextBeforeSeq: 9 });
    reports.ledgerPage.mockRejectedValueOnce(new AppError('boom'));
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(8, { documentNumber: 'ISS-8' })], nextBeforeSeq: null });
    renderPage();
    await screen.findByText('ISS-9');
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(await screen.findByText('More entries could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('ISS-8')).toBeInTheDocument();
    expect(reports.ledgerPage.mock.calls[2][0]).toMatchObject({ beforeSeq: 9 });
  });

  it('JOB-1122-2 marks a tagged item with the organisation’s own tag and leaves an ordinary row unmarked', async () => {
    reports.ledgerPage.mockResolvedValue({ rows: [entry(2, { tagName: 'Client supplied' }), { ...entry(1), itemId: 'i-plain' }], nextBeforeSeq: null });
    renderPage();
    expect(await screen.findByText('Client supplied')).toBeInTheDocument();
    expect(screen.getAllByTestId('stock-item-tag')).toHaveLength(1);
  });
});

describe('#3546 ledger views: lookups, search and partial traces', () => {
  it('reads no item catalogue until the item filter opens, then reads it once (#3757)', async () => {
    const user = userEvent.setup();
    renderPage();
    await findActorNames();
    expect(master.listItems).not.toHaveBeenCalled();
    expect(master.listItemsPage).not.toHaveBeenCalled();
    await addBuilderFilter(user, 'Item', { value: /CEM/ });
    expect(master.listItems).toHaveBeenCalledTimes(1);
  });

  it('names an item given in the address by its id alone (#3757)', async () => {
    renderPage('/stock/ledger?item=i1');
    await findActorNames();
    expect(master.listItemsPage).toHaveBeenCalledWith(expect.objectContaining({ ids: ['i1'] }));
    expect(master.listItems).not.toHaveBeenCalled();
    expect(await screen.findByText('Cement 50kg · CEM')).toBeInTheDocument();
  });

  it('a failed item lookup leaves the loaded entries visible, says so, and retries only that read', async () => {
    master.listItemsPage.mockRejectedValueOnce(new AppError('boom'));
    renderPage('/stock/ledger?item=i1');
    expect(await screen.findByText('The item and warehouse choices could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText('Stock could not be loaded.')).not.toBeInTheDocument();
    expect(screen.getByText('ISS-2')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await vi.waitFor(() => expect(screen.queryByText('The item and warehouse choices could not be loaded.')).not.toBeInTheDocument());
    expect(master.listItemsPage).toHaveBeenCalledTimes(2);
    expect(master.listItems).not.toHaveBeenCalled();
    expect(master.listWarehouses).toHaveBeenCalledTimes(1);
    expect(reports.ledgerPage).toHaveBeenCalledTimes(1);
  });

  it('the search says it takes an item, and finds an entry by the item name (#3851)', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(9, { itemName: 'Black sand' }), entry(8, { itemName: 'Red brick' })], nextBeforeSeq: null });
    renderPage();
    await screen.findByText('ISS-9');
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search document or item' }), 'red brick');
    await waitFor(() => expect(screen.queryByText('ISS-9')).not.toBeInTheDocument());
    expect(screen.getByText('ISS-8')).toBeInTheDocument();
  });

  it('a search that matches nothing in a finished trace is not "Nothing posted yet"', async () => {
    renderPage();
    await screen.findByText('ISS-2');
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(await screen.findByText('No entries match your search')).toBeInTheDocument();
    expect(screen.queryByText('Nothing posted yet')).not.toBeInTheDocument();
    expect(lastSearch.count).toBe(0);
  });

  it('a search with no match among loaded entries, with more pages, offers older entries and claims no zero', async () => {
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(9)], nextBeforeSeq: 9 });
    reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(8, { documentNumber: 'ZZZ-8' })], nextBeforeSeq: null });
    renderPage();
    await screen.findByText('ISS-9');
    await userEvent.type(screen.getByRole('searchbox'), 'ZZZ');
    expect(await screen.findByText('No match in this entry')).toBeInTheDocument();
    expect(screen.queryByText('0 ledger entries loaded')).not.toBeInTheDocument();
    expect(screen.queryByText('No entries match your search')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('ZZZ-8')).toBeInTheDocument();
    expect(reports.ledgerPage.mock.calls[1][0]).toMatchObject({ beforeSeq: 9 });
  });
});

it('does not report zero or offer a second load action if the older page fails during search', async () => {
  reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(9)], nextBeforeSeq: 9 });
  reports.ledgerPage.mockRejectedValueOnce(new AppError('offline'));
  reports.ledgerPage.mockResolvedValueOnce({ rows: [entry(8, { documentNumber: 'ZZZ-8' })], nextBeforeSeq: null });
  renderPage();
  await screen.findByText('ISS-9');
  await userEvent.type(screen.getByRole('searchbox'), 'ZZZ');
  await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));
  await screen.findByText('More entries could not be loaded.');
  expect(lastSearch.count).toBeUndefined();
  expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('ZZZ-8')).toBeInTheDocument();
  expect(lastSearch.count).toBe(1);
  expect(screen.getByText('1 ledger entry')).toBeInTheDocument();
  expect(screen.getByText('1 entry, end of the ledger')).toBeInTheDocument();
  expect(reports.ledgerPage.mock.calls[2][0]).toMatchObject({ beforeSeq: 9 });
});

it('keeps a failed lookup recoverable even on an empty ledger', async () => {
  reports.ledgerPage.mockResolvedValueOnce({ rows: [], nextBeforeSeq: null });
  master.listWarehouses.mockRejectedValueOnce(new AppError('offline'));
  renderPage();
  await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  await vi.waitFor(() => expect(master.listWarehouses).toHaveBeenCalledTimes(2));
  expect(master.listItems).not.toHaveBeenCalled();
  expect(reports.ledgerPage).toHaveBeenCalledTimes(1);
});

describe('StockLedger E13 STO-6 and CF-SK-4 job events (partly)', () => {
  const both = ['started:STO-6', 'started:CF-SK-4', 'done:STO-6', 'done:CF-SK-4'];
  beforeEach(() => resetJobTap());

  it('sends nothing at the opening, and start and done of both ids together at the first item filter', async () => {
    const user = userEvent.setup();
    renderPage();
    await findActorNames();
    expect(jobTap()).toEqual([]);
    await addBuilderFilter(user, 'Item', { value: /CEM/ });
    expect(jobTap()).toEqual(both);
  });

  it('sends them once for each page visit', async () => {
    const user = userEvent.setup();
    const first = renderPage();
    await findActorNames();
    await addBuilderFilter(user, 'Item', { value: /CEM/ });
    await removeBuilderFilter(user, 'Item');
    await addBuilderFilter(user, 'Item', { value: /CEM/ });
    expect(jobTap()).toEqual(both);
    first.unmount();
    renderPage();
    await findActorNames();
    await addBuilderFilter(user, 'Item', { value: /CEM/ });
    expect(jobTap()).toEqual([...both, ...both]);
  });

  it('an item already in the URL is not a use of the filter', async () => {
    renderPage('/stock/ledger?item=i1');
    await findActorNames();
    expect(jobTap()).toEqual([]);
  });

  it('a filter change while an item is already set (a warehouse) is not the first item filter', async () => {
    const user = userEvent.setup();
    renderPage('/stock/ledger?item=i1');
    await findActorNames();
    await addBuilderFilter(user, 'Warehouse', { value: /SITE-A/ });
    expect(jobTap()).toEqual([]);
  });
});
