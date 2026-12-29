import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { axe } from 'jest-axe';
import 'jest-axe/extend-expect';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import stockEn from '@/public/locales/en/stock.json';
import stockIdn from '@/public/locales/id/stock.json';
import { pickOption } from '@/src/test/pickCombobox';

const { master, documents, reports, workOrder, orgFx } = vi.hoisted(() => ({
  master: { listUnits: vi.fn(), listItems: vi.fn(), listWarehouses: vi.fn(), listKeepers: vi.fn() },
  documents: { create: vi.fn(), saveDraft: vi.fn(), post: vi.fn(), get: vi.fn(), costs: vi.fn() },
  reports: { onHand: vi.fn() },
  workOrder: { list: vi.fn() },
  orgFx: { current: { data: { currency: 'IDR', timezone: 'UTC' } as { currency: string; timezone: string } | undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() } },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master, documents, reports }, workOrder } }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => orgFx.current }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
let realRole: Role = 'Engineer';
let effectiveRole: Role = 'Engineer';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole }) }));

const { upload } = vi.hoisted(() => ({ upload: vi.fn() }));
vi.mock('@/src/lib/repositories/stockSiteWork', () => ({ stockSiteWorkRepository: { files: { upload } } }));

import StockCount from './StockCount';
import { __resetJobsForTests } from '@/src/lib/analytics/jobs';

type Tap = { event: string; properties: Record<string, unknown> };
const tapWin = window as unknown as { __pmoAnalyticsTap?: Tap[] };
const jobTap = () => (tapWin.__pmoAnalyticsTap ?? []).filter((e) => e.event.startsWith('user_job_')).map((e) => `${e.event}:${e.properties.job_id}`);

const unit = { id: 'u1', code: 'bag', name: 'Bag', whole_only: true, archived_at: null };
const metre = { id: 'u2', code: 'm', name: 'Metre', whole_only: false, archived_at: null };
const cem = { id: 'i1', code: 'CEM', name: 'Cement 50kg', unit_id: 'u1', archived_at: null };
const cab = { id: 'i2', code: 'CAB', name: 'Cable 4mm', unit_id: 'u2', archived_at: null };
const wh = (id: string, code: string) => ({ id, code, name: `${code} store`, kind: 'site', project_id: null, archived_at: null });
const onHand = (itemId: string, code: string, qty: string) => ({
  itemId, itemCode: code, itemName: code, unitCode: 'm', wholeOnly: false, warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', qtyOnHand: qty,
});
const draft = (over: Record<string, unknown> = {}) => ({
  id: 'd1', number: 'CNT-1', kind: 'count', status: 'Draft', revision: 1, warehouse_id: 'w1', to_warehouse_id: null, project_id: null, procurement_id: null, reason: null, note: null,
  occurred_on: '2026-10-30', created_by: 'me', created_at: 't', posted_by: null, posted_at: null, cancelled_at: null,
  warehouse: { code: 'SITE-A', name: 'Site A' }, to_warehouse: null, project: null, author: { full_name: 'Me' },
  lines: [{ id: 'l1', line_no: 1, item_id: 'i2', quantity: null, counted_quantity: '92', expected_quantity: null, direction: null, boq_item_id: null, source_line_id: null, item: { code: 'CAB', name: 'Cable 4mm', unit: { code: 'm', whole_only: false } } }],
  ...over,
});

const renderAt = (path: string, role: Role = 'Engineer', viewingAs: Role = role) => {
  realRole = role; effectiveRole = viewingAs;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <ToastProvider>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/stock/new/:kind" element={<StockCount />} />
            <Route path="/stock/documents/:documentId/edit" element={<StockCount />} />
            <Route path="/stock/documents" element={<p>stock documents</p>} />
            <Route path="/stock/documents/:documentId" element={<p>document page</p>} />
          </Routes>
        </MemoryRouter>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

async function pickItem(search: string, option: RegExp, n = '') {
  await userEvent.click(screen.getByRole('combobox', { name: new RegExp(`^Item${n}`) }));
  await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), search);
  await userEvent.click(await screen.findByRole('option', { name: option }));
}

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  orgFx.current = { data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
  master.listUnits.mockResolvedValue([unit, metre]);
  master.listItems.mockResolvedValue([cem, cab]);
  master.listWarehouses.mockResolvedValue([wh('w1', 'SITE-A'), wh('w2', 'SITE-B')]);
  master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
  reports.onHand.mockResolvedValue([onHand('i2', 'CAB', '100')]);
  documents.create.mockResolvedValue('doc-1');
  documents.saveDraft.mockResolvedValue(undefined);
  documents.post.mockResolvedValue(undefined);
  documents.get.mockResolvedValue(draft());
  documents.costs.mockResolvedValue([]);
  workOrder.list.mockResolvedValue([
    { id: 'wo-1', wo_number: 'WO-001', title: 'Pipeline Tie-in', status: 'Issued', client_po_number: null },
    { id: 'wo-c', wo_number: 'WO-CAN', title: 'Cancelled WO', status: 'Cancelled', client_po_number: null },
  ]);
});

describe('StockCount', () => {
  it('#3757: a reopened draft starts the warehouse, unit and keeper reads with the draft, not after it', async () => {
    documents.get.mockReturnValue(new Promise(() => {}));
    renderAt('/stock/documents/d1/edit');
    await waitFor(() => {
      expect(master.listWarehouses).toHaveBeenCalledTimes(1);
      expect(master.listUnits).toHaveBeenCalledTimes(1);
      expect(master.listKeepers).toHaveBeenCalledTimes(1);
    });
    expect(master.listItems).not.toHaveBeenCalled();
  });

  it('keeps posting enabled for a nonempty invalid count and validates it inline', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), 'abc');
    const post = screen.getByRole('button', { name: /^Post count/ });
    expect(post).toBeEnabled();
    expect(screen.queryByText(/Another person must post this/)).not.toBeInTheDocument();
    await userEvent.click(post);
    expect(await screen.findByText('Enter the counted quantity (0 or more, up to 3 decimals).')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });
  it('disables posting with a linked reason while keeping draft available', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const bar = screen.getByTestId('form-bar');
    const post = within(bar).getByRole('button', { name: /^Post count/ });
    expect(post).toBeDisabled();
    expect(post).toHaveAccessibleDescription(screen.getByTestId('form-bar-reason').textContent ?? '');
    expect(within(bar).getByRole('button', { name: 'Save draft' })).toBeEnabled();
  });
  it('shows disabled posting with view-as guidance', async () => {
    renderAt('/stock/new/count', 'Admin', 'Engineer');
    await screen.findByLabelText(/^Warehouse/);
    const bar = screen.getByTestId('form-bar');
    expect(within(bar).getByRole('button', { name: /^Post count/ })).toBeDisabled();
    expect(within(bar).getByTestId('form-bar-reason')).toHaveTextContent(/view/i);
    fireEvent.submit(screen.getByTestId('stock-count-form'));
    expect(documents.create).not.toHaveBeenCalled();
    expect(documents.post).not.toHaveBeenCalled();
  });
  it('points to retry when the stock balance fails to load', async () => {
    reports.onHand.mockRejectedValue(new Error('offline'));
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await waitFor(() => expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Retry loading the details'));
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });
  it('names a missing unit cost for newly found stock', async () => {
    renderAt('/stock/new/count', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cem', /Cement 50kg · CEM/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '5');
    await userEvent.type(screen.getByLabelText(/^Reason/), 'Found stock');
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Enter unit cost first');
  });
  it('keeps an actionable bar when no warehouse is available', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderAt('/stock/new/count');
    await waitFor(() => expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Ask an administrator'));
  });
  it('names the next missing count field in the bar', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(screen.getByTestId('form-bar-reason')).toHaveTextContent('Choose an item first');
  });
  it('keeps draft and post actions in the shared bar', async () => {
    renderAt('/stock/new/count', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    const bar = await screen.findByTestId('form-bar');
    expect(within(bar).getByRole('button', { name: /save draft/i })).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: /^post/i })).toBeInTheDocument();
  });

  it('C1: tells a keeper who owns a colleague draft before they try to save it', async () => {
    documents.get.mockResolvedValue(draft({ created_by: 'author-2', author: { full_name: 'Alex' } }));
    renderAt('/stock/documents/d1/edit', 'Project Manager');

    expect(await screen.findByText('This draft was created by Alex. Only its author can save changes.')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  });

  it('JOB-1122-11 a new count says before saving which roles post a difference, from the posting rule', async () => {
    renderAt('/stock/new/count', 'Engineer');
    expect(await screen.findByTestId('stock-count-who-posts')).toHaveTextContent('someone else posts it: Material Coordinator, Finance, Project Manager, Executive or Admin.');
  });

  it('C16 an opened draft says it is being edited, and a new sheet does not', async () => {
    renderAt('/stock/documents/d1/edit');
    expect(await screen.findByText(/Editing a saved draft: nothing changes in stock until you post it\./)).toBeInTheDocument();
    cleanup();
    renderAt('/stock/new/count');
    expect(await screen.findByLabelText(/^Warehouse/)).toBeInTheDocument();
    expect(screen.queryByText(/Editing a saved draft/)).not.toBeInTheDocument();
  });

  it('FR-STK-025 the count sheet shows the system quantity next to each counted quantity and the variance preview', async () => {
    const { container } = renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    expect(await screen.findByTestId('system-1')).toHaveTextContent('100');
    expect(screen.getByTestId('variance-1')).toHaveTextContent('-8');
    expect(await axe(container)).toHaveNoViolations();
  });

  it('#3362 the counted box shows no unit before an item is chosen, then the unit beside the figure', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(screen.queryByText('The unit shows once you pick the item.')).not.toBeInTheDocument();
    expect(screen.getByLabelText(/^Counted/)).not.toHaveAccessibleDescription(/Enter the quantity in/);
    await pickItem('cab', /Cable 4mm · CAB/);
    expect(screen.getByLabelText(/^Counted/)).toHaveAccessibleDescription(/Enter the quantity in /);
    expect(screen.getByTestId('count-line-1')).toHaveTextContent(/\bm\b/);
  });

  it('asks before Cancel discards typed count quantities and Stay keeps the count', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await screen.findByRole('alertdialog', { name: 'Discard your changes?' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText(/^Counted/)).toHaveValue('92');
    expect(screen.queryByText('stock documents')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    expect(await screen.findByText('stock documents')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('C2 StockCount.tsx:175-180 (FR-STK-025) confirms replacing entered count lines with stock on hand', async () => {
    reports.onHand.mockResolvedValue([onHand('i1', 'CEM', '40'), onHand('i2', 'CAB', '100')]);
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    await userEvent.click(await screen.findByRole('button', { name: 'Fill from stock on hand' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Replace the count lines?' });
    expect(dialog).toHaveTextContent(/all current lines and entered counts will be replaced/i);
    expect(screen.getAllByLabelText(/^Counted/)[0]).toHaveValue('92');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Replace lines' }));
    expect(screen.getByTestId('system-1')).toHaveTextContent('40');
    expect(screen.getByTestId('system-2')).toHaveTextContent('100');
    expect(screen.getAllByLabelText(/^Counted/)[0]).toHaveValue('');
  });

  it.each([['id-ID', '1.000,5', '1000.5'], ['id-ID', '1,5', '1.5'], ['en-US', '1,000.5', '1000.5']])('%s: a counted quantity typed "%s" is saved as %s', async (numberLocale, typed, posted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), typed);
    await userEvent.type(screen.getByLabelText(/^Reason/), 'recount');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0].lines[0].countedQuantity).toBe(posted);
  });

  it.each([['id-ID', '1.5'], ['en-US', '1,5']])('%s: a counted quantity typed in the other convention ("%s") is refused beside the field', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), typed);
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter the counted quantity (0 or more, up to 3 decimals).')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('FR-STK-062 the author sees "Another person must post this" and no Post button when there is a variance', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    expect(await screen.findByText('Another person must post this, not its author: Material Coordinator, Finance, Project Manager, Executive or Admin.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Post count/ })).toBeDisabled();
    fireEvent.submit(screen.getByTestId('stock-count-form'));
    expect(documents.create).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/^Reason/), 'two rolls damaged');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0]).toEqual({ kind: 'count', warehouseId: 'w1', reason: 'two rolls damaged', lines: [{ itemId: 'i2', countedQuantity: '92' }] });
    expect(documents.create.mock.calls[0][1]).toMatchObject({ post: false });
    expect(await screen.findByText('document page')).toBeInTheDocument();
  });

  it('W7 a count with a difference asks for the reason before it is saved; one with no difference never asks', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    expect(screen.queryByLabelText(/^Reason/)).toBeNull();
    await userEvent.clear(screen.getByLabelText(/^Counted/));
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Say why the stock changed.')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
  });

  it('#3140 the sheet takes the client form number and the signed copy, sent with the save', async () => {
    upload.mockResolvedValue(undefined);
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    await userEvent.type(screen.getByLabelText(/^Client form number/), ' JC-117 ');
    const file = new File(['x'], 'joint-count.pdf', { type: 'application/pdf' });
    await userEvent.upload(screen.getByLabelText(/^Signed copy/), file);
    await userEvent.click(await screen.findByRole('button', { name: /^Post count/ }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0]).toMatchObject({ externalRef: 'JC-117' });
    await waitFor(() => expect(upload).toHaveBeenCalledWith('org-1', 'doc-1', file, null));
  });

  it('#3140 an adjustment sheet does not ask for a client form number', async () => {
    renderAt('/stock/new/adjustment', 'Project Manager');
    await screen.findByLabelText(/^Warehouse/);
    expect(screen.queryByLabelText(/^Client form number/)).toBeNull();
  });

  it('FR-STK-062 a count with no variance may be posted by its author', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    await userEvent.click(await screen.findByRole('button', { name: /^Post count/ }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][1]).toMatchObject({ post: true });
  });

  it('FR-STK-025 finding stock where the system holds none asks for a unit cost before sending', async () => {
    renderAt('/stock/new/count', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cem', /Cement 50kg · CEM/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '5');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Enter the unit cost: the system holds none of this item.')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/^Unit cost/), '40');
    await userEvent.type(screen.getByLabelText(/^Reason/), 'found in the yard');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalled());
    expect(documents.create.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', countedQuantity: '5', unitCost: '40' }]);
  });

  it('shows the organisation currency beside the unit cost and preserves the exact amount in a foreign currency', async () => {
    orgFx.current = { data: { currency: 'USD', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    renderAt('/stock/new/count', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cem', /Cement 50kg · CEM/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '5');
    const cost = screen.getByLabelText(/^Unit cost/);
    expect(cost.parentElement).toHaveTextContent('USD');
    expect(cost.parentElement).not.toHaveTextContent('IDR');
    await userEvent.type(cost, '40.125');
    await userEvent.type(screen.getByLabelText(/^Reason/), 'found in the yard');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalled());
    expect(documents.create.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', countedQuantity: '5', unitCost: '40.125' }]);
  });

  it('shows no guessed currency while the organisation currency loads, and keeps the unit cost editable', async () => {
    orgFx.current = { data: undefined, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    renderAt('/stock/new/count', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cem', /Cement 50kg · CEM/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '5');
    const cost = screen.getByLabelText(/^Unit cost/);
    expect(cost.parentElement).not.toHaveTextContent(/IDR|USD/);
    await userEvent.type(cost, '40');
    expect(cost).toHaveValue('40');
    await userEvent.type(screen.getByLabelText(/^Reason/), 'found in the yard');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalled());
    expect(documents.create.mock.calls[0][0].lines).toEqual([{ itemId: 'i1', countedQuantity: '5', unitCost: '40' }]);
  });

  it('a reopened draft shows the stored unit cost in the organisation currency and keeps its exact value', async () => {
    orgFx.current = { data: { currency: 'USD', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: vi.fn() };
    documents.get.mockResolvedValue(draft({ number: 'ADJ-1', kind: 'adjustment', reason: 'found',
      lines: [{ ...draft().lines[0], quantity: '10', counted_quantity: null, direction: 'in' }] }));
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '70.0000' }]);
    renderAt('/stock/documents/d1/edit', 'Project Manager');
    const cost = await screen.findByDisplayValue('70.0000');
    expect(cost.parentElement).toHaveTextContent('USD');
    expect(cost.parentElement).not.toHaveTextContent('IDR');
  });

  it.each([['id-ID', '70,000'], ['en-US', '70.000']])('an untouched count draft with the stored counted quantity 70.000 opens in %s as "%s" and saves the same number', async (numberLocale, shown) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'UTC' });
    onTestFinished(() => resetActiveLocale());
    documents.get.mockResolvedValue(draft({ reason: 'recount', lines: [{ ...draft().lines[0], counted_quantity: '70.000' }] }));
    renderAt('/stock/documents/d1/edit', 'Project Manager');
    expect(await screen.findByLabelText(/^Counted/)).toHaveValue(shown);
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.saveDraft).toHaveBeenCalled());
    expect(documents.saveDraft.mock.calls[0][1].lines).toEqual([{ itemId: 'i2', countedQuantity: '70' }]);
  });
  it.each([['id-ID', '70,500'], ['en-US', '70.500']])('an untouched adjust draft with the stored quantity 70.500 opens in %s as "%s" and saves the same number', async (numberLocale, shown) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'UTC' });
    onTestFinished(() => resetActiveLocale());
    documents.get.mockResolvedValue(draft({ number: 'ADJ-1', kind: 'adjustment', reason: 'found', lines: [{ ...draft().lines[0], quantity: '70.500', counted_quantity: null, direction: 'out' }] }));
    renderAt('/stock/documents/d1/edit', 'Project Manager');
    expect(await screen.findByDisplayValue(shown)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.saveDraft).toHaveBeenCalled());
    expect(documents.saveDraft.mock.calls[0][1].lines).toEqual([{ itemId: 'i2', quantity: '70.5', direction: 'out' }]);
  });

  const adjInDraft = () => draft({ number: 'ADJ-1', kind: 'adjustment', reason: 'found',
    lines: [{ ...draft().lines[0], quantity: '10', counted_quantity: null, direction: 'in' }] });
  it.each([['id-ID', '70,0000'], ['en-US', '70.0000']])('an untouched adjust-in draft with a stored unit cost opens in %s as "%s" and saves with that same cost', async (numberLocale, shown) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'UTC' });
    try {
      documents.get.mockResolvedValue(adjInDraft());
      documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '70.0000' }]);
      renderAt('/stock/documents/d1/edit', 'Project Manager');
      expect(await screen.findByDisplayValue(shown)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(documents.saveDraft).toHaveBeenCalled());
      expect(documents.saveDraft.mock.calls[0][1].lines).toEqual([{ itemId: 'i2', quantity: '10', direction: 'in', unitCost: '70' }]);
    } finally { resetActiveLocale(); }
  });

  it.each([['id-ID', '1250,1250'], ['en-US', '1250.1250']])('an untouched count draft with stored cost 1250.1250 opens in %s as "%s" and saves the same value, so nothing is lost on a later post', async (numberLocale, shown) => {
    setActiveLocale({ locale: numberLocale.slice(0, 2), numberLocale, timezone: 'UTC' });
    try {
      reports.onHand.mockResolvedValue([]); // nothing on hand: the count line carries a cost
      documents.get.mockResolvedValue(draft({ reason: 'recount' }));
      documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '1250.1250' }]);
      renderAt('/stock/documents/d1/edit', 'Project Manager');
      expect(await screen.findByDisplayValue(shown)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
      await waitFor(() => expect(documents.saveDraft).toHaveBeenCalled());
      expect(documents.saveDraft.mock.calls[0][1].lines).toEqual([{ itemId: 'i2', countedQuantity: '92', unitCost: '1250.125' }]);
      expect(Number(documents.saveDraft.mock.calls[0][1].lines[0].unitCost)).toBe(Number('1250.1250'));
    } finally { resetActiveLocale(); }
  });

  it('a Draft can be saved, reopened and edited, then posted (save first, then post)', async () => {
    renderAt('/stock/documents/d1/edit');
    const counted = await screen.findByLabelText(/^Counted/);
    expect(counted).toHaveValue('92');
    expect(await screen.findByRole('combobox', { name: /^Item/ })).toHaveTextContent('Cable 4mm · CAB'); // the reopened line names its item: the name, then the code
    await userEvent.clear(counted);
    await userEvent.type(counted, '100');
    await userEvent.click(await screen.findByRole('button', { name: /^Post count/ }));
    await waitFor(() => expect(documents.post).toHaveBeenCalledWith('d1', 2));   // the revision the save just made
    expect(documents.saveDraft).toHaveBeenCalledWith('d1', { kind: 'count', warehouseId: 'w1', lines: [{ itemId: 'i2', countedQuantity: '100' }] });
    expect(documents.saveDraft.mock.invocationCallOrder[0]).toBeLessThan(documents.post.mock.invocationCallOrder[0]);
    expect(await screen.findByText('document page')).toBeInTheDocument();
  });

  it('FR-STK-024 a reopened adjust-in with a cost on file says so and keeps it (the save sends no cost, the server keeps the stored one)', async () => {
    documents.get.mockResolvedValue(adjInDraft());
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true }]);             // below rank 20: the cost itself is not sent
    renderAt('/stock/documents/d1/edit');
    expect(await screen.findByText('A unit cost is on file. Leave empty to keep it.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.saveDraft).toHaveBeenCalled());
    expect(documents.saveDraft.mock.calls[0][1].lines).toEqual([{ itemId: 'i2', quantity: '10', direction: 'in' }]);
  });

  it('FR-STK-063 at rank >= 20 a reopened adjust-in shows the stored unit cost in the field', async () => {
    documents.get.mockResolvedValue(adjInDraft());
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '70.0000' }]);
    renderAt('/stock/documents/d1/edit', 'Project Manager');
    expect(await screen.findByDisplayValue('70.0000')).toBeInTheDocument();
  });

  it('FR-STK-024 an adjustment needs a reason and sends the direction; its author can only save it', async () => {
    renderAt('/stock/new/adjustment');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.selectOptions(screen.getByLabelText(/^Direction/), 'out');
    await userEvent.type(screen.getByLabelText(/^Quantity/), '2');
    expect(screen.getByText(/Another person must post this/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Post/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(await screen.findByText('Say why the stock changed.')).toBeInTheDocument();
    expect(documents.create).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText(/^Reason/), 'damaged');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalled());
    expect(documents.create.mock.calls[0][0]).toEqual({ kind: 'adjustment', warehouseId: 'w1', reason: 'damaged', lines: [{ itemId: 'i2', quantity: '2', direction: 'out' }] });
  });

  it('AC-STK-032 loading, then populated', async () => {
    renderAt('/stock/new/count');
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByLabelText(/^Warehouse/)).toBeInTheDocument();
  });

  it('AC-STK-032 empty: no warehouse you keep', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderAt('/stock/new/count');
    expect(await screen.findByText('You keep no warehouse')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Post count/ })).toBeDisabled();
  });

  it('AC-STK-032 error shows a retry, never a fabricated zero', async () => {
    reports.onHand.mockRejectedValueOnce(new Error('boom'));
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    expect(await screen.findByText('The quantities on hand could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByTestId('system-1')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByTestId('system-1')).toHaveTextContent('100');
  });

  it('AC-NBR-032 (P) items pending: the header is editable and only the line editor shows loading; submit waits', async () => {
    master.listItems.mockReturnValue(new Promise(() => {}));
    renderAt('/stock/new/count');
    const warehouse = await screen.findByLabelText(/^Warehouse/);
    expect(warehouse).toBeEnabled();
    await pickOption(warehouse, /SITE-A/);
    const lines = screen.getByTestId('stock-lines-region');
    expect(within(lines).getByTestId('liststate-loading')).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: /^Item/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
  });

  it('AC-NBR-032 (P) the loading reserve is the smaller form until a warehouse is chosen', async () => {
    master.listItems.mockReturnValue(new Promise(() => {}));
    renderAt('/stock/new/count');
    const warehouse = await screen.findByLabelText(/^Warehouse/);
    const reserve = () => screen.getByTestId('stock-lines-loading').style.getPropertyValue('--lines-phone');
    expect(reserve()).toBe('276px');
    await pickOption(warehouse, /SITE-A/);
    expect(reserve()).toBe('246px');
  });

  it('AC-NBR-032 (F) units failed: the header stays editable and the line editor shows the error with retry', async () => {
    master.listUnits.mockRejectedValueOnce(new Error('boom'));
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    const lines = screen.getByTestId('stock-lines-region');
    expect(await within(lines).findByRole('button', { name: /retry/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Warehouse/)).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save draft' })).toBeDisabled();
    await userEvent.click(within(lines).getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('combobox', { name: /^Item/ })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save draft' })).toBeEnabled());
  });

  it('FR-STK-064 a view-as session keeps the page read-only', async () => {
    renderAt('/stock/new/count', 'Admin', 'Engineer');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
  });

  it('AC-SCW-004 optional work-order picker appears for project site warehouses, excludes cancelled WOs, hides on central, and sends workOrderId', async () => {
    master.listWarehouses.mockResolvedValue([
      { id: 'w-site', code: 'SITE-1', name: 'Site 1', kind: 'site', project_id: 'proj-1', archived_at: null },
      { id: 'w-cen', code: 'CEN', name: 'Central', kind: 'central', project_id: null, archived_at: null },
    ]);
    master.listKeepers.mockResolvedValue([
      { warehouse_id: 'w-site', user_id: 'me', org_id: 'org-1' },
      { warehouse_id: 'w-cen', user_id: 'me', org_id: 'org-1' },
    ]);
    reports.onHand.mockResolvedValue([{ ...onHand('i2', 'CAB', '100'), warehouseId: 'w-site' }]);
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /CEN/);
    expect(screen.queryByRole('combobox', { name: /^Work order/i })).not.toBeInTheDocument();

    await pickOption(screen.getByLabelText(/^Warehouse/), /SITE-1/);
    const woCombo = await screen.findByRole('combobox', { name: /^Work order/i });
    await userEvent.click(woCombo);
    expect(await screen.findByRole('option', { name: /WO-001/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /WO-CAN/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('option', { name: /WO-001/ }));

    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    await userEvent.click(screen.getByLabelText(/^Reason/));
    await userEvent.paste('joint count shortage');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(documents.create.mock.calls[0][0]).toEqual({
      kind: 'count', warehouseId: 'w-site', workOrderId: 'wo-1', reason: 'joint count shortage',
      lines: [{ itemId: 'i2', countedQuantity: '92' }],
    });
  });

  it('AC-SCW-004 reopening a draft count loads its workOrderId and clearing it sends null on save', async () => {
    master.listWarehouses.mockResolvedValue([
      { id: 'w1', code: 'SITE-A', name: 'Site A', kind: 'site', project_id: 'proj-1', archived_at: null },
    ]);
    documents.get.mockResolvedValue(draft({ work_order_id: 'wo-1', reason: 'closeout' }));
    renderAt('/stock/documents/d1/edit');
    const woCombo = await screen.findByRole('combobox', { name: /^Work order/i });
    await waitFor(() => expect(woCombo).toHaveTextContent(/WO-001/));
    await userEvent.click(screen.getByRole('button', { name: /clear/i }));
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(documents.saveDraft).toHaveBeenCalledTimes(1));
    expect(documents.saveDraft.mock.calls[0][1]).toMatchObject({ kind: 'count', warehouseId: 'w1', workOrderId: null });
  });
});

describe('E13 STO-4 and CF-SK-6 job events', () => {
  beforeEach(() => { __resetJobsForTests(); tapWin.__pmoAnalyticsTap = []; });

  it('starts when a count opens and finishes when the post resolves', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(jobTap()).toEqual(['user_job_started:STO-4', 'user_job_started:CF-SK-6']);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    await userEvent.click(await screen.findByRole('button', { name: /^Post count/ }));
    await waitFor(() => expect(jobTap()).toEqual(['user_job_started:STO-4', 'user_job_started:CF-SK-6', 'user_job_done:STO-4', 'user_job_done:CF-SK-6']));
  });

  it('sends no done when the save rejects', async () => {
    documents.create.mockRejectedValue(new Error('refused'));
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    await userEvent.click(await screen.findByRole('button', { name: /^Post count/ }));
    await waitFor(() => expect(documents.create).toHaveBeenCalledTimes(1));
    expect(jobTap()).toEqual(['user_job_started:STO-4', 'user_job_started:CF-SK-6']);
  });

  it('an adjustment starts nothing', async () => {
    renderAt('/stock/new/adjustment', 'Project Manager');
    await screen.findByLabelText(/^Warehouse/);
    expect(jobTap()).toEqual([]);
  });
  it('the ready count primary names its result and the number of items', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(within(screen.getByTestId('form-bar')).getByRole('button', { name: 'Post count' })).toBeDisabled();
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '100');
    expect(within(screen.getByTestId('form-bar')).getByRole('button', { name: 'Post count of 1 item' })).toBeEnabled();
  });
});

describe('#3362 count sheet grid', () => {
  it('puts the sheet in one grid under the column heads, in the pictured order', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    const sheet = screen.getByTestId('count-sheet');
    const heads = Array.from(sheet.querySelectorAll('[data-sheet] > [aria-hidden="true"] > span')).map((e) => e.textContent);
    expect(heads).toEqual(['#', 'Item', 'In system', 'Counted', 'Difference', 'Unit cost (enter only)', '']);
    const row = within(sheet).getByTestId('count-line-1');
    expect(within(row).getByTestId('system-1')).toHaveTextContent('100');
    expect(within(row).getByTestId('variance-1')).toHaveTextContent('-8');
    expect(within(row).getByLabelText(/^Counted/)).toHaveValue('92');
    // the cost column keeps its place on a row that needs no cost
    expect(within(row).queryByLabelText(/^Unit cost/)).toBeNull();
    expect(within(sheet).getByText('1 line · 1 differs from the book')).toBeInTheDocument();
    expect(within(within(sheet).getByRole('heading', { name: 'Count sheet' }).closest('div')!.parentElement!).getByRole('button', { name: 'Fill from stock on hand' })).toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Add another line' })).toBeInTheDocument();
  });

  it('orders the page: Where, Count sheet, who posts, Reason, Details, then the bar', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    const order = [
      screen.getByLabelText(/^Warehouse/),
      screen.getByTestId('count-sheet'),
      screen.getByTestId('stock-count-who-posts'),
      screen.getByLabelText(/^Reason/),
      screen.getByLabelText(/^Client form number/),
      screen.getByTestId('form-bar'),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    expect(screen.getByText('Needed because 1 line differs.', { exact: false })).toBeInTheDocument();
  });

  it('removes a line with an icon button named for its line, only with two or more lines', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(screen.queryByRole('button', { name: /^Remove line/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Add another line' }));
    expect(screen.getAllByRole('button', { name: /^Remove line/ })).toHaveLength(2);
    await userEvent.click(screen.getByRole('button', { name: 'Remove line 2' }));
    expect(screen.queryByRole('button', { name: /^Remove line/ })).toBeNull();
  });

  it('an adjustment uses the same grid with Quantity and Direction', async () => {
    renderAt('/stock/new/adjustment', 'Project Manager');
    await screen.findByLabelText(/^Warehouse/);
    const sheet = await screen.findByTestId('count-sheet');
    const heads = Array.from(sheet.querySelectorAll('[data-sheet] > [aria-hidden="true"] > span')).map((e) => e.textContent);
    expect(heads).toEqual(['#', 'Item', 'In system', 'Quantity', 'Direction', 'Unit cost', '']);
  });

  const visible = (el: HTMLElement) => {
    expect(el).toBeVisible();
    expect(el.closest('.sr-only')).toBeNull();
  };
  const adjIn = (over: Record<string, unknown> = {}) => draft({ number: 'ADJ-1', kind: 'adjustment', reason: 'found', lines: [{ ...draft().lines[0], quantity: '10', counted_quantity: null, direction: 'in' }], ...over });

  it('shows the average-cost hint beside the cost field of an adjust-in line on the grid', async () => {
    documents.get.mockResolvedValue(adjIn());
    renderAt('/stock/documents/d1/edit', 'Project Manager');
    visible(await screen.findByText('Leave empty to use the average cost.'));
  });

  it('shows "a unit cost is on file" beside the cost field on the grid', async () => {
    documents.get.mockResolvedValue(adjIn());
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true }]);
    renderAt('/stock/documents/d1/edit');
    visible(await screen.findByText('A unit cost is on file. Leave empty to keep it.'));
  });

  it('puts every error of a row in one full-width row under it, and each field points at its message there', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.type(screen.getByLabelText(/^Counted/), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    const errors = await screen.findByTestId('count-line-1-errors');
    expect(errors.querySelectorAll('[role="alert"], [id$="-err"]').length).toBeGreaterThanOrEqual(2);
    const counted = screen.getByLabelText(/^Counted/);
    const item = screen.getByRole('combobox', { name: /^Item/ });
    for (const field of [counted, item]) {
      const ids = (field.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean);
      expect(ids.some((id) => errors.querySelector(`[id="${id}"]`))).toBe(true);
    }
  });

  it.each([[700, 'card'], [1100, 'grid']])('at %ipx the sheet is a %s: Remove is reached where it is drawn (first on a card, last in the grid)', async (width, mode) => {
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(width);
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await userEvent.click(screen.getByRole('button', { name: 'Add another line' }));
    const row = screen.getByTestId('count-line-1');
    const remove = within(row).getByRole('button', { name: 'Remove line 1' });
    const item = within(row).getByRole('combobox', { name: /^Item/ });
    expect(row.closest('[data-sheet]')).toHaveAttribute('data-sheet', mode);
    expect(item.compareDocumentPosition(remove) & (mode === 'card' ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING)).toBeTruthy();
    vi.mocked(Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!.get!).mockRestore();
  });

  it('names the count reason for the difference, and keeps "Reason" for an adjustment', async () => {
    const view = renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    await userEvent.type(screen.getByLabelText(/^Counted/), '92');
    expect(await screen.findByLabelText(/^Reason for the difference/)).toBeInTheDocument();
    view.unmount();
    renderAt('/stock/new/adjustment', 'Project Manager');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    expect(await screen.findByLabelText(/^Reason/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/^Reason for the difference/)).toBeNull();
  });
});

it('#2445 prints the unit beside the system quantity and the variance in the language of the screen', async () => {
  i18next.addResourceBundle('id', 'stock', stockIdn, true, true);
  await i18next.changeLanguage('id');
  onTestFinished(async () => { await i18next.changeLanguage('en'); });
  documents.get.mockResolvedValue(draft({ lines: [{ ...draft().lines[0], item_id: 'i1', counted_quantity: '9', item: { code: 'CEM', name: 'Cement 50kg', unit: { code: 'bag', whole_only: true } } }] }));
  reports.onHand.mockResolvedValue([{ ...onHand('i1', 'CEM', '10'), unitCode: 'bag' }]);
  renderAt('/stock/documents/d1/edit');
  await waitFor(() => expect(screen.getByTestId('system-1')).toHaveTextContent('10 sak'));
  expect(screen.getByTestId('variance-1')).toHaveTextContent('-1 sak');
});

describe('StockCount moves focus to the first wrong field (#2082)', () => {
  it('a refused count is focused, tied to its message and announced', async () => {
    renderAt('/stock/new/count');
    await pickOption(await screen.findByLabelText(/^Warehouse/), /SITE-A/);
    await pickItem('cab', /Cable 4mm · CAB/);
    const counted = screen.getByLabelText(/^Counted/);
    await userEvent.type(counted, 'abc');
    await userEvent.click(screen.getByRole('button', { name: /^Post count/ }));
    const message = 'Enter the counted quantity (0 or more, up to 3 decimals).';
    expect((await screen.findByText(message)).closest('[role="alert"]')).not.toBeNull();
    expect(counted).toHaveAccessibleDescription(expect.stringContaining(message));
    await waitFor(() => expect(counted).toHaveFocus());
  });

  it('a draft without a warehouse moves focus to the warehouse', async () => {
    renderAt('/stock/new/count', 'Admin');
    const warehouse = await screen.findByLabelText(/^Warehouse/);
    const save = screen.getByRole('button', { name: 'Save draft' });
    await waitFor(() => expect(save).toBeEnabled());
    await userEvent.click(save);
    await waitFor(() => expect(warehouse).toHaveFocus());
    expect(warehouse).toHaveAttribute('aria-invalid', 'true');
  });
});
