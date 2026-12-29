import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { MemoryRouter } from 'react-router';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import type { ProjectConsumption } from '@/src/lib/db/stockReports';

const { consumption, ledger, visibility } = vi.hoisted(() => ({ consumption: { report: vi.fn() }, ledger: vi.fn(), visibility: { maySee: true } }));
vi.mock('@/src/hooks/useHidePrices', async (original) => ({ ...await original<typeof import('@/src/hooks/useHidePrices')>(), useMaySeePrices: () => visibility.maySee }));
vi.mock('@/src/hooks/useStock', async (original) => ({ ...await original<typeof import('@/src/hooks/useStock')>(), useStockLedger: ledger }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { consumption } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useFxOrgDay', () => ({ useFxOrgDay: () => ({ day: '2026-11-01' }) }));

import ConsumptionReport from './ConsumptionReport';
import { defaultMonthRange as defaultRange } from '@/src/lib/stockFormat';

const key = (b: string, i: string) => ({ boqItemId: b, boqItemCode: b.toUpperCase(), boqDescription: `Work ${b}`, itemId: i, itemCode: i.toUpperCase(), itemName: `Item ${i}`, unitCode: 'bag' });
const report = (over: Partial<ProjectConsumption> = {}): ProjectConsumption => ({
  from: '2026-08-01', to: '2026-11-30',
  months: [
    { ...key('w1', 'cem'), month: '2026-10-01', issued: '45', returned: '0', netConsumed: '45', issuedBy: ['Ana Admin'] },
    { ...key('w1', 'cem'), month: '2026-11-01', issued: '22', returned: '3', netConsumed: '19', issuedBy: ['Kai Keeper'] },
    { ...key('w2', 'reb'), month: '2026-11-01', issued: '120', returned: '0', netConsumed: '120', issuedBy: ['Kai Keeper'] },
  ],
  allowances: [{ ...key('w1', 'cem'), id: 'a1', plannedQuantity: '60', netToDate: '64', variance: '4', overAllowance: true },
               { ...key('w3', 'cab'), id: 'a2', plannedQuantity: '300', netToDate: '150', variance: '-150', overAllowance: false }],
  unplanned: [{ ...key('w2', 'reb'), netToDate: '120' }],
  erpUnattributed: [],
  ...over,
});
const renderIt = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><ConsumptionReport projectId="p1" /></MemoryRouter></QueryClientProvider>);
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => { vi.clearAllMocks(); visibility.maySee = true; ledger.mockReturnValue({ data: { pages: [{ rows: [{ id: 'l1', documentId: 'doc1', kind: 'issue', documentNumber: 'ST-1', occurredOn: '2026-11-20', qtyDelta: '-22', unitCode: 'bag', actorName: 'Kai Keeper' }], nextBeforeSeq: null }] }, isPending: false, isError: false, hasNextPage: false }); });

describe('Project consumption report', () => {
  it('shows unit-separated authoritative figures while collapsed without exposing restricted prices', async () => {
    visibility.maySee = false;
    consumption.report.mockResolvedValue(report({ months: [
      { ...key('w1', 'cem'), month: '2026-11-01', issued: '2', returned: '0', netConsumed: '2', issuedBy: [], netValue: '12345' },
      { ...key('w2', 'reb'), unitCode: 'kg', month: '2026-11-01', issued: '3', returned: '0', netConsumed: '3', issuedBy: [], netValue: '400' },
    ] }));
    renderIt();
    const breakdown = await screen.findByTestId('project-material-breakdown');
    const category = within(breakdown).getByRole('row', { name: /Material activity/ });
    expect(category).toHaveTextContent('2 bag');
    expect(category).toHaveTextContent('3 kg');
    expect(category).not.toHaveTextContent(/12[.,]?345/);
    expect(ledger).not.toHaveBeenCalled();
  });

  it('shows a complete value total but marks a partially withheld total unknown', async () => {
    const base = { ...key('w1', 'cem'), month: '2026-11-01', issued: '2', returned: '0', netConsumed: '2', issuedBy: [] };
    consumption.report.mockResolvedValue(report({ months: [{ ...base, netValue: '100.25' }, { ...base, itemId: 'other', netValue: '20.75' }] }));
    const view = renderIt();
    let category = within(await screen.findByTestId('project-material-breakdown')).getByRole('row', { name: /Material activity/ });
    expect(category).toHaveTextContent(/121/);
    view.unmount();
    consumption.report.mockResolvedValue(report({ months: [{ ...base, netValue: '100.25' }, { ...base, itemId: 'other' }] }));
    renderIt();
    category = within(await screen.findByTestId('project-material-breakdown')).getByRole('row', { name: /Material activity/ });
    expect(category).toHaveTextContent('—');
    expect(category).not.toHaveTextContent('100');
  });

  it('opens a month and item to its dated movement without changing the report', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    const breakdown = await screen.findByTestId('project-material-breakdown');
    expect(ledger).not.toHaveBeenCalled();
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Material activity' }));
    await userEvent.click(within(breakdown).getByRole('button', { name: /Nov 2026.*CEM.*W1/ }));
    expect(within(breakdown).getByText(/ST-1/).closest('li')).toHaveTextContent('20 Nov');
    expect(within(breakdown).getByRole('link', { name: 'ST-1' })).toHaveAttribute('href', '/stock/documents/doc1');
    expect(ledger).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'p1', itemId: 'cem', boqItemId: 'w1', from: '2026-11-01', to: '2026-11-30' }));
    expect(screen.getByRole('table', { name: 'By month' })).toHaveTextContent('19');
  });
  it('reports unavailable detail instead of an empty movement list', async () => {
    consumption.report.mockResolvedValue(report()); ledger.mockReturnValue({ data: undefined, isPending: false, isError: true });
    renderIt();
    const breakdown = await screen.findByTestId('project-material-breakdown');
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Material activity' }));
    await userEvent.click(within(breakdown).getByRole('button', { name: /Nov 2026.*CEM.*W1/ }));
    expect(within(breakdown).getByText('Movement details are unavailable.')).toBeVisible();
  });

  it('shows four movements first and can reach additional pages', async () => {
    const fetchNextPage = vi.fn();
    const rows = Array.from({ length: 5 }, (_, n) => ({ id: `line-${n}`, kind: 'issue', documentNumber: `DOC-${n}`, occurredOn: '2026-11-20', qtyDelta: '-1', unitCode: 'bag', actorName: null }));
    ledger.mockReturnValue({ data: { pages: [{ rows }] }, isPending: false, isError: false, hasNextPage: true, fetchNextPage });
    consumption.report.mockResolvedValue(report());
    renderIt();
    const breakdown = await screen.findByTestId('project-material-breakdown');
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Material activity' }));
    await userEvent.click(within(breakdown).getByRole('button', { name: /Nov 2026.*CEM.*W1/ }));
    expect(within(breakdown).queryByText(/DOC-4/)).toBeNull();
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Show more movements' }));
    expect(within(breakdown).getByText(/DOC-4/)).toBeVisible();
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Show more movements' }));
    expect(fetchNextPage).toHaveBeenCalledOnce();
  });
  it('shows the server-supplied monthly value without plan or variance columns', async () => {
    consumption.report.mockResolvedValue(report({ months: [{ ...key('w1', 'cem'), month: '2026-11-01', issued: '2', returned: '0', netConsumed: '2', issuedBy: [], netValue: '12345' }] }));
    renderIt();
    const breakdown = await screen.findByTestId('project-material-breakdown');
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Material activity' }));
    expect(breakdown).toHaveTextContent(/12[.,]345/);
    expect(within(breakdown).queryByRole('columnheader', { name: /plan|variance/i })).toBeNull();
  });
  it('does not show a value in the expansion when prices are hidden', async () => {
    visibility.maySee = false;
    consumption.report.mockResolvedValue(report({ months: [{ ...key('w1', 'cem'), month: '2026-11-01', issued: '2', returned: '0', netConsumed: '2', issuedBy: [], netValue: '12345' }] }));
    renderIt();
    const breakdown = await screen.findByTestId('project-material-breakdown');
    await userEvent.click(within(breakdown).getByRole('button', { name: 'Material activity' }));
    expect(within(breakdown).queryByRole('columnheader', { name: 'Value' })).toBeNull();
    expect(breakdown).not.toHaveTextContent('12345');
  });
  it('keeps every allowance, monthly, and unplanned row readable', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();

    const allowances = await screen.findByTestId('consumption-phone-allowances');
    const months = await screen.findByTestId('consumption-phone-months');
    const unplanned = await screen.findByTestId('consumption-phone-unplanned');

    expect(within(allowances).getByText('W1')).toBeInTheDocument();
    expect(within(allowances).getByText('Over allowance')).toBeInTheDocument();
    expect(within(months).getAllByRole('row')).toHaveLength(4);
    expect(within(months).getAllByText('Nov 2026')).toHaveLength(2);
    expect(within(months).getAllByText('Kai Keeper')).toHaveLength(2);
    expect(within(unplanned).getByText('REB')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'By month' })).toBeInTheDocument();
  });

  it('defaults to the org\'s current month and the three before it', () => {
    expect(defaultRange('2026-11-15')).toEqual({ fromMonth: '2026-08', toMonth: '2026-11' });
    expect(defaultRange('2026-02-03')).toEqual({ fromMonth: '2025-11', toMonth: '2026-02' });
  });

  it('FR-STK-042 asks for whole months ending in the ORG\'s current month (D9: stock dates are org dates, not browser dates)', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    await screen.findByRole('table', { name: 'By month' });
    expect(consumption.report).toHaveBeenCalledWith('p1', '2026-08-01', '2026-11-30');
  });

  it('changing To month keeps the value and reloads the selected inclusive month range', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    await screen.findByRole('table', { name: 'By month' });
    consumption.report.mockClear();

    fireEvent.change(screen.getByLabelText('To month'), { target: { value: '2026-10' } });

    expect(screen.getByLabelText('To month')).toHaveValue('2026-10');
    await waitFor(() => expect(consumption.report).toHaveBeenCalledWith('p1', '2026-08-01', '2026-10-31'));
  });

  it('AC-STK-022 the report renders one row per month x work item x item with issued, returned, net and who issued it', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    const table = await screen.findByRole('table', { name: 'By month' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('Nov 2026');
    expect(rows[1]).toHaveTextContent('W1');
    expect(rows[1]).toHaveTextContent('CEM');
    expect(rows[1]).toHaveTextContent('22');
    expect(rows[1]).toHaveTextContent('3');
    expect(rows[1]).toHaveTextContent('19');
    expect(rows[1]).toHaveTextContent('Kai Keeper');
  });

  it('AC-STK-023 a row over its allowance shows the variance and an "Over allowance" flag with text, not colour alone (WCAG)', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    const table = await screen.findByRole('table', { name: 'Against allowance' });
    const [, over, under] = within(table).getAllByRole('row');
    expect(over).toHaveTextContent('+4');
    expect(within(over).getByText('Over allowance')).toBeInTheDocument();
    expect(under).toHaveTextContent('-150');
    expect(within(under).queryByText('Over allowance')).not.toBeInTheDocument();
  });

  it('AC-STK-023 an item with no allowance shows consumption only and appears in the "Unplanned" list', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    const unplanned = await screen.findByRole('table', { name: 'Issued without an allowance' });
    expect(within(unplanned).getByText('REB')).toBeInTheDocument();
    const allowance = screen.getByRole('table', { name: 'Against allowance' });
    expect(within(allowance).queryByText('REB')).not.toBeInTheDocument();
  });

  it('AC-STK-020 value columns appear only when the server sent a value', async () => {
    consumption.report.mockResolvedValue(report());
    const a = renderIt();
    await screen.findByRole('table', { name: 'By month' });
    expect(screen.queryByRole('columnheader', { name: 'Value' })).not.toBeInTheDocument();
    a.unmount();
    consumption.report.mockResolvedValue(report({ months: [{ ...key('w1', 'cem'), month: '2026-10-01', issued: '1', returned: '0', netConsumed: '1', issuedBy: [], netValue: '8.50' }] }));
    renderIt();
    expect(within(await screen.findByRole('table', { name: 'By month' })).getByRole('columnheader', { name: 'Value' })).toBeInTheDocument();
  });

  it('FR-STK-044 an RPC failure shows an error with retry and never a zero', async () => {
    consumption.report.mockRejectedValueOnce(new Error('boom'));
    renderIt();
    expect(await screen.findByText('Consumption could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByText('0')).not.toBeInTheDocument();
    consumption.report.mockResolvedValue(report());
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('table', { name: 'By month' })).toBeInTheDocument();
  });

  it('AC-STK-032 loading and empty states', async () => {
    let resolve: (v: ProjectConsumption) => void = () => {};
    consumption.report.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderIt();
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    resolve(report({ months: [], allowances: [], unplanned: [] }));
    expect(await screen.findByText('No material issued to this project in these months')).toBeInTheDocument();
  });

  it('#1626 a reversed month range says so and asks nothing of the server', async () => {
    consumption.report.mockResolvedValue(report());
    renderIt();
    await screen.findByRole('table', { name: 'By month' });
    consumption.report.mockClear();
    fireEvent.change(screen.getByLabelText('From month'), { target: { value: '2026-12' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('The first month is after the last month. Choose a start month on or before the end month.');
    expect(screen.queryByText('Consumption could not be loaded.')).toBeNull();
    expect(consumption.report).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('From month'), { target: { value: '2026-09' } });
    await screen.findByRole('table', { name: 'By month' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('#3541 first content of the Materials tab', () => {
  const marker = () => document.querySelector('[data-first-content]')?.getAttribute('data-first-content');
  it('is pending while the report loads and ready when it answers', async () => {
    let answer!: (value: ProjectConsumption) => void;
    consumption.report.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    renderIt();
    expect(marker()).toBe('pending');
    await waitFor(() => expect(consumption.report).toHaveBeenCalled());
    answer(report({ months: [], allowances: [], unplanned: [] }));
    await waitFor(() => expect(marker()).toBe('ready'));
  });
  it('does not mark a failed report', async () => {
    consumption.report.mockRejectedValue(new Error('offline'));
    renderIt();
    await waitFor(() => expect(marker()).toBeUndefined());
  });
});
