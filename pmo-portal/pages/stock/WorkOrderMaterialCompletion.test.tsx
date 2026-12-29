import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const h = vi.hoisted(() => ({
  row: {} as Record<string, string>, withCost: false, examples: false, empty: false, warnAhead: false, missing: false, completionError: false, woPending: false, enabledArgs: [] as unknown[],
  woError: false, woFetching: false, completionFetching: false, woRefetch: vi.fn(), completionRefetch: vi.fn(),
}));
const EXAMPLES = [
  { itemId: 'i1', itemCode: 'PIPE', itemName: 'Pipe', unitCode: 'PCS', issued: '15', used: '10', returned: '3', movedIn: '11', movedOut: '3', countedDifference: '1', balance: '9' },
  { itemId: 'i2', itemCode: 'VALVE', itemName: 'Valve moved in', unitCode: 'PCS', issued: '44', used: '44', returned: '0', movedIn: '2', movedOut: '0', countedDifference: '-2', balance: '-2' },
  { itemId: 'i3', itemCode: 'FREE', itemName: 'Client-supplied', unitCode: 'PCS', issued: '0', used: '3', returned: '0', movedIn: '0', movedOut: '0', countedDifference: '0', balance: '-3' },
  { itemId: 'i4', itemCode: 'CONF', itemName: 'Plain row', unitCode: 'PCS', issued: '2', used: '1', returned: '0', movedIn: '0', movedOut: '0', countedDifference: '0', balance: '1' },
];
const completion = () => ({
  rows: h.empty ? [] : h.examples ? EXAMPLES : [{ itemId: 'i1', itemCode: 'PIPE', itemName: 'Steel pipe', unitCode: 'm', issued: '10', used: '6', returned: '2', movedIn: '5', movedOut: '1', countedDifference: '-1', balance: '3', ...h.row,
    ...(h.withCost ? { issuedValue: '40.0000', returnedValue: '8', balanceValue: '12.0000' } : {}) }],
  totals: h.empty ? [] : h.examples ? [{ unitCode: 'PCS', issued: '61', used: '58', returned: '3', movedIn: '13', movedOut: '3', countedDifference: '-1', balance: '5' }] : [{ unitCode: 'm', issued: '10', used: '6', returned: '2', movedIn: '5', movedOut: '1', countedDifference: '-1', balance: '3' }],
  valueTotals: h.withCost ? { issued: '40.0000', returned: '8', balance: '12.0000' } : null,
  // The banner's data rides in the same completion read (#3344).
  progress: h.warnAhead
    ? { thresholdPct: 30, progressPct: 25, items: [{ itemId: 'i1', itemCode: 'PIPE', itemName: 'Steel pipe', unitCode: 'm', plannedQty: '10', issuedQty: '6', issuedPct: 60, gapPp: 35, unplanned: false, warn: true }] }
    : { thresholdPct: null, progressPct: null, items: [] },
});
vi.mock('@/src/hooks/useOrgName', () => ({ useOrgName: () => 'Acme' }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: () => ({ isPending: h.woPending, isError: h.woError, isFetching: h.woFetching, data: h.missing || h.woPending ? null : { id: 'wo1', wo_number: 'WO-7', title: 'Pump house', currency: 'IDR' }, refetch: h.woRefetch }) }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useWorkOrderMaterialCompletion: (_id: unknown, enabled: unknown) => (h.enabledArgs.push(enabled), { isPending: false, isError: h.completionError, isFetching: h.completionFetching, data: completion(), refetch: h.completionRefetch }) }));
import WorkOrderMaterialCompletion from './WorkOrderMaterialCompletion';

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  h.row = {}; h.withCost = false; h.examples = false; h.empty = false; h.warnAhead = false; h.missing = false; h.completionError = false; h.woPending = false; h.enabledArgs = [];
  h.woError = false; h.woFetching = false; h.completionFetching = false;
  h.woRefetch.mockReset(); h.completionRefetch.mockReset();
});
const renderPage = (id = '11111111-1111-4111-8111-111111111111') => render(<MemoryRouter initialEntries={[`/work-orders/${id}/material-completion`]}><Routes><Route path="/work-orders/:id/material-completion" element={<WorkOrderMaterialCompletion />} /></Routes></MemoryRouter>);

describe('WorkOrderMaterialCompletion (1124d)', () => {
  it('starts the completion read with the work order read, not after it', () => {
    h.woPending = true;
    renderPage();
    expect(h.enabledArgs.length).toBeGreaterThan(0);
    expect(h.enabledArgs.every((enabled) => enabled === true)).toBe(true);
  });
  it('shows not found for an invalid work order id', () => {
    renderPage('bad-id');
    expect(screen.getByRole('region', { name: /not found/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument();
  });
  it('shows a single not-found state with a back action when the work order is missing even if the completion read fails', () => {
    h.missing = true; h.completionError = true;
    renderPage();
    expect(screen.getByRole('region', { name: /not found/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /back/i })).toBeInTheDocument();
    expect(screen.queryByText(/couldn.t load|could not be loaded/i)).not.toBeInTheDocument();
  });
  it('AC-WMC-001 lists each material with its issued, returned, moved, counted and balance figures, and totals per unit', () => {
    renderPage();
    expect(screen.getAllByText('Material completion').length).toBeGreaterThan(0);
    expect(screen.getByText('PIPE')).toBeInTheDocument();
    for (const h2 of ['Issued', '− Used', '+ Returned', '± Count difference', '= Left']) expect(screen.getAllByText(h2).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('material-completion-total').length).toBeGreaterThan(0);
    expect(screen.getByRole('rowheader', { name: /^Totals/ })).toBeInTheDocument();
  });
  it('renders inside the list page template', () => {
    renderPage();
    const header = screen.getByTestId('list-page-header');
    expect(header).toHaveTextContent('Material completion');
    expect(within(header.parentElement as HTMLElement).getAllByTestId('material-completion-total').length).toBeGreaterThan(0);
  });
  it('AC-WMC-001 the row reads issued 10, used 6, left 3 in that order', () => {
    renderPage();
    const cells = within(screen.getByText('PIPE').closest('tr')!).getAllByRole('cell').map((c) => c.textContent);
    expect(cells.slice(1, 3)).toEqual(['10', '6']);
    expect(cells[cells.length - 1]).toBe('3');
  });
  const num = (text: string | null) => Number((text ?? '').replace('−', '-'));
  it('#3848 every row reads as one sum: issued − used + returned ± count difference = left', () => {
    h.examples = true;
    renderPage();
    for (const code of ['PIPE', 'VALVE', 'FREE', 'CONF']) {
      const [, issued, used, returned, counted, left] = within(screen.getByText(code).closest('tr')!).getAllByRole('cell').map((c) => num(c.textContent));
      expect(issued - used + returned + counted).toBe(left);
    }
    // The totals row obeys the same sum.
    const [issued, used, returned, counted, left] = within(screen.getByTestId('material-completion-total')).getAllByRole('cell').map((c) => num(c.textContent));
    expect(issued - used + returned + counted).toBe(left);
  });
  it('#3848 the headers carry the operators and the unit column is gone', () => {
    h.examples = true;
    renderPage();
    const heads = screen.getAllByRole('columnheader').map((c) => c.textContent);
    expect(heads).toEqual(['Material', 'Issued', '− Used', '+ Returned', '± Count difference', '= Left']);
  });
  it('#3848 the explanation line shows only on a row whose left is negative, and the unit sits under the name', () => {
    h.examples = true;
    renderPage();
    const notes = screen.getAllByTestId('material-completion-negative');
    expect(notes).toHaveLength(2);
    expect(notes[0]).toHaveTextContent(/^Left is negative:/);
    expect(screen.getByText('VALVE').closest('tr')!.nextElementSibling).toBe(notes[0].closest('tr'));
    expect(screen.getByText('PIPE').closest('tr')!.nextElementSibling).not.toBe(notes[0].closest('tr'));
    expect(screen.getByText('CONF').closest('tr')!.nextElementSibling).toBeNull();
    expect(within(screen.getByText('PIPE').closest('tr')!).getByText(/^PCS/)).toBeInTheDocument();
  });
  it('#3848 moved in and out show under the name only on a row that moved stock', () => {
    h.examples = true;
    renderPage();
    expect(within(screen.getByText('PIPE').closest('tr')!).getByText(/Moved in 11 · out 3/)).toBeInTheDocument();
    expect(within(screen.getByText('VALVE').closest('tr')!).getByText(/Moved in 2 · out 0/)).toBeInTheDocument();
    expect(within(screen.getByText('FREE').closest('tr')!).queryByText(/Moved in/)).not.toBeInTheDocument();
    expect(within(screen.getByText('CONF').closest('tr')!).queryByText(/Moved in/)).not.toBeInTheDocument();
  });
  it('#3848 on screen the paper frame drops its margin so the table uses the card width, and print keeps the paper', () => {
    renderPage();
    const paper = screen.getByTestId('print-document');
    expect(paper.className).toMatch(/(^|\s)max-w-none/);
    expect(paper.className).not.toMatch(/max-w-4xl/);
    expect(paper.className).toMatch(/print:max-w-none/);
    expect(paper.className).not.toMatch(/(^|\s)sm:p-10/);
  });
  it('AC-WMC-005 shows the issued-share warning above the table, from the completion data, without printing it', () => {
    h.warnAhead = true;
    renderPage();
    const banner = screen.getByText('Items issued ahead of progress: 1');
    expect(banner.closest('.print\\:hidden')).not.toBeNull();
  });
  it('AC-WMC-005 no warning when the completion carries no comparison', () => {
    renderPage();
    expect(screen.queryByText(/Items issued ahead of progress/)).not.toBeInTheDocument();
  });
  it('AC-WMC-003 shows no cost figures when the database sent none', () => {
    renderPage();
    expect(screen.queryByText('Issued value')).not.toBeInTheDocument();
    expect(screen.queryByTestId('material-completion-value-totals')).not.toBeInTheDocument();
  });
  it('AC-WMC-003 shows cost columns and value totals only when the database sent them', () => {
    h.withCost = true;
    renderPage();
    expect(screen.getAllByText('Issued value').length).toBeGreaterThan(0);
    expect(screen.getByTestId('material-completion-value-totals')).toBeInTheDocument();
  });
  it('AC-WMC-001 a work order with no movements says so instead of printing a row of zeros', () => {
    h.empty = true;
    renderPage();
    expect(screen.getByText('No material has moved on this work order.')).toBeInTheDocument();
  });
});

describe('WorkOrderMaterialCompletion reads as one sum (#3848)', () => {
  const text = (el: Element) => (el.textContent ?? '').replace(/\u00a0/g, ' ');
  const headers = () => screen.getAllByRole('columnheader').map(text);
  const materialRow = () => screen.getByText('PIPE').closest('tr')!;
  it('orders the columns as the sum, with the sign of each step in its header', () => {
    renderPage();
    expect(headers()).toEqual(['Material', 'Issued', '− Used', '+ Returned', '± Count difference', '= Left']);
    expect(within(materialRow()).getAllByRole('cell').slice(1).map(text)).toEqual(['10', '6', '2', '-1', '3']);
  });
  it('adds the two value columns after Left for a role that sees cost', () => {
    h.withCost = true;
    renderPage();
    expect(headers().slice(5)).toEqual(['= Left', 'Issued value', 'Left value']);
    const totals = within(screen.getByTestId('material-completion-value-totals'));
    expect(totals.getByRole('rowheader')).toHaveAttribute('colspan', '6');
    expect(totals.getAllByRole('cell')).toHaveLength(2);
  });
  it('puts moved in and moved out under the material name with the unit, in the row and in the unit total', () => {
    renderPage();
    expect(text(within(materialRow()).getAllByRole('cell')[0])).toContain('m · Moved in 5 · out 1');
    const total = screen.getByTestId('material-completion-total');
    expect(text(within(total).getByRole('rowheader'))).toContain('m · Moved in 5 · out 1');
    expect(within(total).getAllByRole('cell')).toHaveLength(5);
  });
  it('leaves out a move of zero and keeps the unit', () => {
    h.row = { movedIn: '0', movedOut: '0' };
    renderPage();
    expect(text(within(materialRow()).getAllByRole('cell')[0])).toMatch(/Steel pipe\s*m$/);
  });
  it.each(['0', '3'])('shows no explanation when Left is %s', (balance) => {
    h.row = { balance };
    renderPage();
    expect(screen.queryByText(/exceed what was recorded/)).not.toBeInTheDocument();
  });
});

describe('Issued on the report and on the Material tab (#3848)', () => {
  it.each([['en', stockEn], ['id', stockId]])('two definitions carry two labels (%s)', (_lang, stock) => {
    expect(stock.siteWork.balance.issued).not.toBe(stock.materialCompletion.issued);
    expect(stock.siteWork.balance.issuedValue).not.toBe(stock.materialCompletion.issuedValue);
  });
});

describe('WorkOrderMaterialCompletion retry (#3546 material close)', () => {
  const retryButton = () => screen.getByRole('button', { name: 'Retry' });
  it('reads no completion for an invalid work order id', () => {
    renderPage('bad-id');
    expect(h.enabledArgs).toEqual([false]);
    expect(h.woRefetch).not.toHaveBeenCalled();
    expect(h.completionRefetch).not.toHaveBeenCalled();
  });
  it('repeats only the work order read when only that read failed', () => {
    h.woError = true;
    renderPage();
    fireEvent.click(retryButton());
    expect(h.woRefetch).toHaveBeenCalledTimes(1);
    expect(h.completionRefetch).not.toHaveBeenCalled();
  });
  it('repeats only the completion read when only that read failed', () => {
    h.completionError = true;
    renderPage();
    fireEvent.click(retryButton());
    expect(h.completionRefetch).toHaveBeenCalledTimes(1);
    expect(h.woRefetch).not.toHaveBeenCalled();
  });
  it('repeats each failed read once when both failed', () => {
    h.woError = true; h.completionError = true;
    renderPage();
    fireEvent.click(retryButton());
    expect(h.woRefetch).toHaveBeenCalledTimes(1);
    expect(h.completionRefetch).toHaveBeenCalledTimes(1);
  });
  it('does not repeat a read that is already fetching', () => {
    h.woError = true; h.woFetching = true;
    renderPage();
    fireEvent.click(retryButton());
    expect(h.woRefetch).not.toHaveBeenCalled();
  });
  it('sends no second request for a second press while the retry runs', () => {
    h.woError = true;
    h.woRefetch.mockReturnValue(new Promise(() => undefined));
    renderPage();
    const button = retryButton();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(h.woRefetch).toHaveBeenCalledTimes(1);
  });
  it('keeps Retry mounted and focused while an initial error retries', () => {
    h.woError = true;
    h.woRefetch.mockReturnValue(new Promise(() => undefined));
    renderPage();
    const button = retryButton();
    button.focus();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveTextContent('Trying again');
    expect(document.activeElement).toBe(button);
  });
  it('keeps the busy action focused when a retry returns to pending', () => {
    h.woError = true;
    h.woRefetch.mockReturnValue(new Promise(() => undefined));
    const page = () => <MemoryRouter initialEntries={['/work-orders/11111111-1111-4111-8111-111111111111/material-completion']}>
      <Routes><Route path="/work-orders/:id/material-completion" element={<WorkOrderMaterialCompletion />} /></Routes>
    </MemoryRouter>;
    const view = render(page());
    const button = retryButton();
    button.focus();
    fireEvent.click(button);
    h.woError = false; h.woPending = true; h.woFetching = true;
    view.rerender(page());
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
  });

  it('allows a later Retry once the earlier retry settles', async () => {
    h.woError = true;
    h.woRefetch.mockResolvedValue(undefined);
    renderPage();
    fireEvent.click(retryButton());
    await act(async () => undefined);
    fireEvent.click(retryButton());
    await waitFor(() => expect(h.woRefetch).toHaveBeenCalledTimes(2));
  });
});
