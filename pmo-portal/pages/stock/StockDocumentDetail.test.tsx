import { describe, it, expect, vi, afterEach, beforeAll, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import i18next from 'i18next';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { setPricesHidden } from '@/src/lib/priceReadPath';
import { AppError } from '@/src/lib/appError';
import stockEn from '@/public/locales/en/stock.json';

const { documents, reports, master, consumption, files } = vi.hoisted(() => ({
  documents: { get: vi.fn(), cancel: vi.fn(), post: vi.fn(), costs: vi.fn() },
  reports: { ledgerAll: vi.fn(), onHand: vi.fn() },
  master: { listKeepers: vi.fn() },
  consumption: { report: vi.fn() },
  files: { list: vi.fn(), upload: vi.fn(), download: vi.fn(), remove: vi.fn(), archive: vi.fn() },
}));
vi.mock('@/src/lib/repositories/stockSiteWork', () => ({ stockSiteWorkRepository: { files } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { documents, reports, master, consumption } } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' } }) }));
let role: Role = 'Engineer';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: role, effectiveRole: role }) }));
const workOrderRead = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: (...a: unknown[]) => { workOrderRead(...a); return { data: null }; } }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [{ id: 'me', full_name: 'Eka Engineer' }], isPending: false, isError: false }) }));
const nameLookup = vi.hoisted(() => vi.fn(() => ({ data: [{ id: 'me', full_name: 'Eka Engineer' }] })));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: nameLookup }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));

import StockDocumentDetail from './StockDocumentDetail';

const detail = (over: Record<string, unknown> = {}) => ({
  id: 'd1', org_id: 'org-1', number: 'ISS-1', kind: 'issue', status: 'Posted', revision: 4, warehouse_id: 'w1', to_warehouse_id: null, project_id: 'p1', procurement_id: null, reason: null, note: 'for slab', occurred_on: '2026-10-30',
  created_by: 'me', created_at: '2026-10-30T03:00:00Z', posted_by: 'me', posted_at: '2026-10-30T03:00:00Z', cancelled_at: null,
  warehouse: { code: 'SITE-A', name: 'Site A' }, to_warehouse: null, project: { name: 'Tower A' }, author: { full_name: 'Eka Engineer' },
  lines: [{ id: 'l1', line_no: 1, item_id: 'i1', quantity: '30', counted_quantity: null, expected_quantity: null, direction: null, boq_item_id: 'b1', source_line_id: null, item: { code: 'CEM', name: 'Cement 50kg', unit: { code: 'bag', whole_only: true } } }],
  ...over,
});
const entry = { seq: 5, id: 'e5', documentId: 'd1', documentNumber: 'ISS-1', documentStatus: 'Posted', kind: 'issue', postedAt: 't', occurredOn: '2026-10-30', postedBy: 'me', actorName: 'Eka', itemId: 'i1', itemCode: 'CEM', itemName: 'Cement', unitCode: 'bag', warehouseId: 'w1', warehouseCode: 'SITE-A', projectId: 'p1', projectName: 'Tower A', boqItemId: null, boqItemCode: null, qtyDelta: '-30', qtyAfter: '70' };

const countDraft = (over: Record<string, unknown> = {}) => detail({
  number: 'CNT-1', kind: 'count', status: 'Draft', project_id: null, project: null, posted_by: null, posted_at: null,
  lines: [{ id: 'l1', line_no: 1, item_id: 'i2', quantity: null, counted_quantity: '92', expected_quantity: null, direction: null, boq_item_id: null, source_line_id: null, item: { code: 'CAB', name: 'Cable 4mm', unit: { code: 'm', whole_only: false } } }],
  ...over,
});
const adjDraft = (over: Record<string, unknown> = {}) => detail({
  number: 'ADJ-1', kind: 'adjustment', status: 'Draft', created_by: 'someone-else', reason: 'found in the yard', project_id: null, project: null, posted_by: null, posted_at: null,
  lines: [{ id: 'l1', line_no: 1, item_id: 'i2', quantity: '10', counted_quantity: null, expected_quantity: null, direction: 'in', boq_item_id: null, source_line_id: null, item: { code: 'CAB', name: 'Cable 4mm', unit: { code: 'm', whole_only: false } } }],
  ...over,
});
const renderPage = (r: Role = 'Engineer') => {
  role = r;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}><ToastProvider><MemoryRouter initialEntries={['/stock/documents/d1']}>
      <Routes>
        <Route path="/stock/documents/:documentId" element={<StockDocumentDetail />} />
        <Route path="/stock/documents" element={<p>list page</p>} />
        <Route path="/stock/documents/:documentId/edit" element={<p>edit page</p>} />
        <Route path="/stock/ledger" element={<p>ledger page</p>} />
        <Route path="/projects/:projectId" element={<p>project page</p>} />
      </Routes>
    </MemoryRouter></ToastProvider></QueryClientProvider>,
  );
};

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  files.list.mockResolvedValue([]);
  files.upload.mockResolvedValue(undefined);
  documents.get.mockResolvedValue(detail());
  documents.cancel.mockResolvedValue(undefined);
  documents.post.mockResolvedValue(undefined);
  reports.ledgerAll.mockResolvedValue([entry]);
  reports.onHand.mockResolvedValue([]);
  documents.costs.mockResolvedValue([]);
  master.listKeepers.mockResolvedValue([]);
  consumption.report.mockResolvedValue({ from: 'a', to: 'b', months: [], allowances: [], unplanned: [] });
});

afterEach(() => act(() => setPricesHidden(false)));

describe('StockDocumentDetail (AC-STK-032)', () => {
  it('keeps the receipt and its entries readable when the ledger omits stock values', async () => {
    act(() => setPricesHidden(true));
    documents.get.mockResolvedValue(detail({ kind: 'receive', number: 'RCV-1' }));
    reports.ledgerAll.mockResolvedValue([{ ...entry, kind: 'receive', qtyDelta: '30' }]);
    renderPage();
    expect(await screen.findByText('RCV-1')).toBeVisible();
    expect(screen.queryByText('—')).toBeNull();
    expect(screen.getByTestId('record-header-hidden-line')).toHaveTextContent('1 figure hidden for your role: Value');
    expect(await screen.findByText('+30 bag')).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: /^Value$/ })).toBeNull();
  });

  it('shows the document kind as the title and the number separately', async () => {
    documents.get.mockResolvedValue(detail({ kind: 'receive', number: 'RCV-1' }));
    renderPage();
    const header = await screen.findByTestId('record-header');
    expect(within(header).getByRole('heading', { level: 1 })).not.toHaveTextContent('RCV-1');
    expect(within(header).getByText('RCV-1')).toBeInTheDocument();
  });

  it('T3 the document renders inside the record shell', async () => {
    documents.get.mockResolvedValue(detail({ kind: 'receive', number: 'RCV-1' }));
    renderPage();
    const shell = await screen.findByTestId('record-shell');
    expect(shell).toHaveTextContent('RCV-1');
    expect(shell.querySelector('nav[aria-label="Record trail"]')).toBeNull();
    expect(screen.getByRole('link', { name: 'Ledger' })).toBeInTheDocument();
  });

  it('AC-WORP-004 opens the readable work order named by the stock document', async () => {
    documents.get.mockResolvedValue(detail({ work_order_id: 'wo1', work_order: { id: 'wo1', wo_number: 'WO-1', title: 'Install' } }));
    renderPage();
    expect(await screen.findByRole('link', { name: 'WO-1' })).toHaveAttribute('href', '/work-orders/wo1');
    // 1201: the number and title come with the document's own read; no second work order read (and its eligibility check) starts.
    expect(workOrderRead).not.toHaveBeenCalled();
  });
  it('1201 a posted record reads the document and its entries only: nobody asks who keeps which location until it matters', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderPage('Engineer');
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    await waitFor(() => expect(reports.ledgerAll).toHaveBeenCalled());
    expect(master.listKeepers).not.toHaveBeenCalled();
  });
  it('1201 a draft reads the keepers, since Post and Cancel depend on them', async () => {
    master.listKeepers.mockResolvedValue([]);
    documents.get.mockResolvedValue(detail({ status: 'Draft', posted_at: null, posted_by: null }));
    renderPage('Engineer');
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    await waitFor(() => expect(master.listKeepers).toHaveBeenCalledTimes(1));
  });
  it('1201 a draft keeps the place of its action while the keeper list is read, then shows Post there', async () => {
    let release: (rows: unknown[]) => void = () => undefined;
    master.listKeepers.mockReturnValue(new Promise((r) => { release = r; }));
    documents.get.mockResolvedValue(detail({ status: 'Draft', posted_at: null, posted_by: null }));
    renderPage('Project Manager');
    expect(await screen.findByTestId('draft-action-space')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Post' })).not.toBeInTheDocument();
    release([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    expect(await screen.findByRole('button', { name: 'Post' })).toBeInTheDocument();
    expect(screen.queryByTestId('draft-action-space')).not.toBeInTheDocument();
  });
  it('a post refused for a missing paper opens the upload and says what to attach', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    documents.get.mockResolvedValue(detail({ status: 'Draft', posted_at: null, posted_by: null }));
    documents.post.mockRejectedValueOnce(new AppError('STK_PAPER_REQUIRED: attach the paper', 'P0001'));
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    const posts = await screen.findAllByRole('button', { name: 'Post', hidden: true });
    await userEvent.click(posts[posts.length - 1]);
    expect((await screen.findAllByText('The draft is saved. Attach the paper')).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Attachments', hidden: true })).toHaveAttribute('aria-expanded', 'true'));
  });
  it('#3854 posting a draft issue names the work order it went to', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    documents.get.mockResolvedValue(detail({ status: 'Draft', posted_at: null, posted_by: null, work_order: { id: 'wo-1', wo_number: 'WO-7', title: 'Slab repair' } }));
    documents.post.mockResolvedValueOnce(undefined);
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    const posts = await screen.findAllByRole('button', { name: 'Post', hidden: true });
    await userEvent.click(posts[posts.length - 1]);
    expect((await screen.findAllByText(/Issued to WO-7 - Slab repair/)).length).toBeGreaterThan(0);
  });
  it('1201 opening the files panel on a posted record reads the keepers once, for the upload right', async () => {
    master.listKeepers.mockResolvedValue([]);
    renderPage('Engineer');
    await screen.findByText('ISS-1');
    await userEvent.click(screen.getByRole('button', { name: 'Attachments' }));
    await waitFor(() => expect(master.listKeepers).toHaveBeenCalledTimes(1));
  });
  it('AC-STK-032 loading, then the header, the lines and the ledger entries it posted', async () => {
    renderPage();
    expect(screen.getByTestId('liststate-loading')).toBeInTheDocument();
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
    expect(screen.getByText('Tower A')).toBeInTheDocument();
    // The ledger read starts once the document has loaded, so its entry shows after the lines.
    await waitFor(() => expect(screen.getAllByText('CEM').length).toBeGreaterThanOrEqual(2));
    expect(reports.ledgerAll).toHaveBeenCalledWith({ documentId: 'd1' });
  });

  it('AC-STK-032 error with retry, and a not-found state for a missing or foreign document', async () => {
    documents.get.mockRejectedValueOnce(new AppError('boom'));
    const { unmount } = renderPage();
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    unmount();
    documents.get.mockResolvedValue(null);
    renderPage();
    expect(await screen.findByText('Document not found')).toBeInTheDocument();
  });

  it('C1: explains that a failed keeper read prevents Post and retries that read', async () => {
    documents.get.mockResolvedValue(detail({ kind: 'issue', status: 'Draft', created_by: 'another-user' }));
    master.listKeepers.mockRejectedValueOnce(new Error('offline'));
    renderPage('Project Manager');

    const errorTitle = await screen.findByText('Could not load stock keepers, so Post is unavailable.');
    const error = errorTitle.closest('[role="alert"]') as HTMLElement | null;
    expect(error).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Post' })).not.toBeInTheDocument();
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    await userEvent.click(within(error!).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('button', { name: 'Post' })).toBeInTheDocument();
  });

  it('AC-STK-020 entry value is hidden when the entries carry no value key', async () => {
    renderPage();
    await screen.findByText('ISS-1');
    expect(screen.queryByText('Value')).not.toBeInTheDocument();
  });

  it('AC-STK-033 a posted document has no cancel action; a Draft shows Cancel draft to its author only', async () => {
    const { unmount } = renderPage();
    await screen.findByText('ISS-1');
    expect(screen.queryByRole('button', { name: 'Cancel draft' })).not.toBeInTheDocument();
    unmount();
    documents.get.mockResolvedValue(detail({ status: 'Draft', created_by: 'someone-else' }));
    const second = renderPage('Engineer');
    await screen.findByText('ISS-1');
    expect(screen.queryByRole('button', { name: 'Cancel draft' })).not.toBeInTheDocument();
    second.unmount();
    documents.get.mockResolvedValue(detail({ status: 'Draft', created_by: 'me' }));
    renderPage('Engineer');
    await userEvent.click(await screen.findByRole('button', { name: /more|actions/i }));
    expect(await screen.findByRole('menuitem', { name: 'Cancel draft' })).toBeInTheDocument();
  });

  it('cancelling a draft asks first, then calls cancel once', async () => {
    documents.get.mockResolvedValue(detail({ status: 'Draft', created_by: 'me' }));
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: /more|actions/i }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Cancel draft' }));
    expect(documents.cancel).not.toHaveBeenCalled();
    await userEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel draft' }));
    await waitFor(() => expect(documents.cancel).toHaveBeenCalledWith('d1'));
  });

  it('FR-STK-062 the author of a draft count reads one line that names who posts it, can reopen it, and has no Post', async () => {
    master.listKeepers.mockResolvedValue([{ warehouse_id: 'w1', user_id: 'me', org_id: 'org-1' }]);
    documents.get.mockResolvedValue(countDraft());
    renderPage('Project Manager');
    expect(await screen.findByText(/Its author cannot post it/)).toBeInTheDocument();
    expect(screen.getAllByText(/Held by|must post/)).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Post' })).not.toBeInTheDocument();
    // The keeper list is asked once the draft is known, so the draft's actions arrive a beat after the record.
    await userEvent.click(await screen.findByRole('button', { name: 'Edit draft' }));
    expect(await screen.findByText('edit page')).toBeInTheDocument();
  });

  it('C2 StockDocumentDetail.tsx:155,158-160,187-191 (FR-STK-062) confirms the balance change before Post', async () => {
    documents.get.mockResolvedValue(countDraft({ created_by: 'someone-else' }));
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Post this stock document?' });
    expect(dialog).toHaveTextContent(/stock on hand will change/i);
    expect(documents.post).not.toHaveBeenCalled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Post' }));
    await waitFor(() => expect(documents.post).toHaveBeenCalledWith('d1', 4));   // the revision on screen
    expect(screen.queryByRole('button', { name: 'Edit draft' })).not.toBeInTheDocument();
  });

  it('FR-STK-025 a posted count shows the counted quantity, the system quantity it stamped and the difference', async () => {
    documents.get.mockResolvedValue(countDraft({ status: 'Posted', lines: [{ ...countDraft().lines[0], expected_quantity: '100' }] }));
    renderPage();
    const table = await screen.findByRole('table', { name: 'Lines' });
    expect(within(table).getByText('System at posting')).toBeInTheDocument();
    expect(within(table).getByText('100')).toBeInTheDocument();
    expect(within(table).getByText('-8')).toBeInTheDocument();
  });

  const onHandRow = (over: Record<string, unknown> = {}) => ({ itemId: 'i2', itemCode: 'CAB', itemName: 'Cable 4mm', unitCode: 'm', wholeOnly: false, warehouseId: 'w1', warehouseCode: 'SITE-A', warehouseName: 'Site A', warehouseKind: 'site', qtyOnHand: '100', ...over });

  it('FR-STK-062 the approver of a Draft count sees the live system quantity and the difference they approve', async () => {
    documents.get.mockResolvedValue(countDraft({ created_by: 'someone-else' }));
    reports.onHand.mockResolvedValue([onHandRow({ valueOnHand: '6000.00', avgCost: '60.0000' })]);
    renderPage('Project Manager');
    const table = await screen.findByRole('table', { name: 'Lines' });
    expect(reports.onHand).toHaveBeenCalledWith({ warehouseId: 'w1', includeZero: true }, expect.any(Function));
    expect(within(table).getByText('System now')).toBeInTheDocument();
    expect(await within(table).findByText('100')).toBeInTheDocument();
    expect(within(table).getByText('-8')).toBeInTheDocument();
    expect(within(table).getByText(/^−\D*480\.00$/)).toBeInTheDocument();     // 8 out at the moving average (rank >= 20)
  });

  it('FR-STK-063 below rank 20 the count approver view shows quantities, never a value', async () => {
    documents.get.mockResolvedValue(countDraft({ created_by: 'someone-else' }));
    reports.onHand.mockResolvedValue([onHandRow()]);                       // the server omitted the cost keys
    renderPage('Engineer');
    const table = await screen.findByRole('table', { name: 'Lines' });
    expect(await within(table).findByText('-8')).toBeInTheDocument();
    expect(within(table).queryByText('Value')).not.toBeInTheDocument();
  });

  it('FR-STK-063 the approver (rank >= 20) sees an adjust-in line\'s unit cost and the value it adds', async () => {
    documents.get.mockResolvedValue(adjDraft());
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '1000000.0000' }]);
    renderPage('Project Manager');
    const table = await screen.findByRole('table', { name: 'Lines' });
    expect(await within(table).findByText(/^\D*1,000,000\.00$/)).toBeInTheDocument();
    expect(within(table).getByText(/^\D*10,000,000\.00$/)).toBeInTheDocument();
  });

  it('FR-STK-062 a draft changed since it was opened is refused, and the page reloads the new version', async () => {
    documents.get.mockResolvedValue(countDraft({ created_by: 'someone-else' }));
    documents.post.mockRejectedValueOnce(new AppError('STK_STALE: this draft changed since you opened it; review it again', 'P0001'));
    renderPage('Project Manager');
    await userEvent.click(await screen.findByRole('button', { name: 'Post' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Post this stock document?' });
    await userEvent.click(within(confirm).getByRole('button', { name: 'Post' }));
    expect((await screen.findAllByText(/changed since you opened it/)).length).toBeGreaterThan(0);
    await waitFor(() => expect(documents.get.mock.calls.length).toBeGreaterThanOrEqual(2));
  });

  it('OQ-STK-7 a posted issue that takes its work item over the allowance says so on the confirmation, as a flag, not a block', async () => {
    const row = { boqItemId: 'b1', boqItemCode: 'W-1', boqDescription: 'Slab', itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', id: 'a1', plannedQuantity: '60', netToDate: '64', variance: '4' };
    consumption.report.mockResolvedValue({ from: '2026-10-30', to: '2026-10-30', months: [], unplanned: [], allowances: [{ ...row, overAllowance: true }] });
    renderPage();
    expect(await screen.findByText(/Over allowance: W-1 has now used 64 of 60 bag planned/)).toBeInTheDocument();
    expect(consumption.report).toHaveBeenCalledWith('p1', '2026-10-30', '2026-10-30');
  });

  it('OQ-STK-7 no notice when the work item is within its allowance, or the document is not a posted issue', async () => {
    const row = { boqItemId: 'b1', boqItemCode: 'W-1', boqDescription: 'Slab', itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', id: 'a1', plannedQuantity: '60', netToDate: '30', variance: '-30' };
    consumption.report.mockResolvedValue({ from: 'a', to: 'b', months: [], unplanned: [], allowances: [{ ...row, overAllowance: false }] });
    const a = renderPage();
    await screen.findAllByText('ISS-1');
    await waitFor(() => expect(consumption.report).toHaveBeenCalled());
    expect(screen.queryByText(/Over allowance/)).not.toBeInTheDocument();
    a.unmount();
    consumption.report.mockClear();
    documents.get.mockResolvedValue(detail({ status: 'Draft', posted_by: null, posted_at: null }));
    renderPage();
    await screen.findAllByText('ISS-1');
    expect(consumption.report).not.toHaveBeenCalled();
  });
});

/** C5: an allowance check that could not run is not a clean bill of health. */
describe('C5 the over-allowance check is never silent', () => {
  it('a failed allowance read says the check could not run and offers a Retry that runs it', async () => {
    const allowance = { boqItemId: 'b1', boqItemCode: 'W-1', boqDescription: 'Slab', itemId: 'i1', itemCode: 'CEM', itemName: 'Cement 50kg', unitCode: 'bag', id: 'a1', plannedQuantity: '60', netToDate: '64', variance: '4' };
    consumption.report.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Could not check whether this issue is over its work-item allowance.')).toBeInTheDocument();
    consumption.report.mockResolvedValue({ from: '2026-10-30', to: '2026-10-30', months: [], unplanned: [], allowances: [{ ...allowance, overAllowance: true }] });
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText(/Over allowance: W-1 has now used 64 of 60 bag planned/)).toBeInTheDocument();
  });
});

/** C1: every failed read on the record is visible and can be re-run. */
describe('C1 a failed line-cost read is not silent', () => {
  it('the lines keep their place and the failed cost read is shown with a Retry that reruns it', async () => {
    documents.get.mockResolvedValue(adjDraft());
    documents.costs.mockRejectedValueOnce(new AppError('boom'));
    renderPage('Project Manager');
    expect(await screen.findByText('The line costs could not be loaded.')).toBeInTheDocument();
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '1000000.0000' }]);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    const table = await screen.findByRole('table', { name: 'Lines' });
    expect(await within(table).findByText(/^\D*1,000,000\.00$/)).toBeInTheDocument();
  });
});

/** C13: money the record already knows stays on the line after posting. */
describe('C13 line money survives posting', () => {
  it('a posted adjustment still shows the unit cost its lines posted at', async () => {
    documents.get.mockResolvedValue(adjDraft({ status: 'Posted', posted_by: 'me', posted_at: '2026-10-30T04:00:00Z' }));
    documents.costs.mockResolvedValue([{ lineId: 'l1', hasCost: true, unitCost: '1000000.0000' }]);
    renderPage('Project Manager');
    const table = await screen.findByRole('table', { name: 'Lines' });
    expect(within(table).getByText('Unit cost')).toBeInTheDocument();
    expect(await within(table).findByText(/^\D*1,000,000\.00$/)).toBeInTheDocument();
  });
});

/** Floor list (all-screens/floor-tests/stock-document-record.md): the items this suite did not yet cover. */
describe('AC-STK-032 floor: every control on the document record still works', () => {
  it('the stock section strip opens the ledger from a document record', async () => {
    renderPage();
    await screen.findByText('ISS-1');
    await userEvent.click(screen.getByRole('link', { name: 'Ledger' }));
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('the project link opens that project record', async () => {
    renderPage();
    await screen.findByText('ISS-1');
    await userEvent.click(screen.getByRole('link', { name: 'Tower A' }));
    expect(await screen.findByText('project page')).toBeInTheDocument();
  });

  it('a failed stock-entries read keeps the record and its Retry refetches only the entries', async () => {
    reports.ledgerAll.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    await screen.findByText('ISS-1');
    const section = screen.getByRole('region', { name: 'Stock entries' });
    expect(await within(section).findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    await userEvent.click(within(section).getByRole('button', { name: 'Retry' }));
    expect(await within(section).findByText('SITE-A')).toBeInTheDocument();
    expect(reports.ledgerAll).toHaveBeenCalledTimes(2);
    expect(documents.get).toHaveBeenCalledTimes(1);
  });

  it('Open in the ledger opens the ledger filtered to this document', async () => {
    renderPage();
    const link = await screen.findByRole('link', { name: 'Open in the ledger' });
    expect(link).toHaveAttribute('href', '/stock/ledger?document=d1');
    await userEvent.click(link);
    expect(await screen.findByText('ledger page')).toBeInTheDocument();
  });

  it('a failed document read offers a Retry that shows the record once the read succeeds', async () => {
    documents.get.mockRejectedValueOnce(new AppError('boom'));
    renderPage();
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    documents.get.mockResolvedValue(detail());
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('ISS-1')).toBeInTheDocument();
  });

  it('a missing document offers the way back to the documents list', async () => {
    documents.get.mockResolvedValue(null);
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Back to documents' }));
    expect(await screen.findByText('list page')).toBeInTheDocument();
  });
});

it('lets the document author add an attachment', async () => {
  renderPage();
  await screen.findByText('ISS-1');
  await userEvent.click(screen.getByRole('button', { name: 'Attachments' }));
  const input = screen.getByLabelText('Choose file');
  const file = new File(['paper'], 'slip.pdf', { type: 'application/pdf' });
  await userEvent.upload(input, file);
  await userEvent.click(screen.getByRole('button', { name: 'Upload attachment' }));
  await waitFor(() => expect(files.upload).toHaveBeenCalledWith('org-1', 'd1', file, null));
});

it('requires a reason to archive a posted attachment', async () => {
  files.list.mockResolvedValue([{ id: 'f1', file_path: 'org-1/d1/f1/slip.pdf', label: 'Slip', uploaded_by: 'me', created_at: '2026-10-30T03:00:00Z', archived_at: null }]);
  files.archive.mockResolvedValue(undefined);
  renderPage();
  await screen.findByText('ISS-1');
  await userEvent.click(screen.getByRole('button', { name: 'Attachments' }));
  await screen.findByRole('button', { name: 'Slip' });
  await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
  expect(screen.getByRole('button', { name: 'Archive' })).toBeDisabled();
  await userEvent.type(screen.getByLabelText(/Reason for archiving/), 'Wrong document');
  await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
  await waitFor(() => expect(files.archive).toHaveBeenCalledWith('f1', 'Wrong document'));
});

it('shows who uploaded the file and when', async () => {
  files.list.mockResolvedValue([{ id: 'f1', file_path: 'org-1/d1/f1/slip.pdf', label: 'Slip', uploaded_by: 'me', created_at: '2026-10-30T03:00:00Z', archived_at: null }]);
  renderPage();
  await screen.findByText('ISS-1');
  await userEvent.click(screen.getByRole('button', { name: 'Attachments' }));
  await screen.findByRole('button', { name: 'Slip' });
  const entry = screen.getByRole('button', { name: 'Slip' }).closest('li')!;
  expect(within(entry).getByText(/Eka Engineer/)).toBeInTheDocument();
  expect(nameLookup).toHaveBeenCalled();
  expect(within(entry).getByText(/2026/)).toBeInTheDocument();
});

it('JOB-1122-2 marks a tagged item on the document lines with the organisation’s own tag and leaves an ordinary line unmarked', async () => {
  documents.get.mockResolvedValue(detail({ lines: [
    { id: 'l1', line_no: 1, item_id: 'i1', quantity: '30', counted_quantity: null, expected_quantity: null, direction: null, boq_item_id: 'b1', source_line_id: null, item: { code: 'CEM', name: 'Cement 50kg', tag: { name: 'Client supplied' }, unit: { code: 'bag', whole_only: true } } },
    { id: 'l2', line_no: 2, item_id: 'i2', quantity: '5', counted_quantity: null, expected_quantity: null, direction: null, boq_item_id: 'b1', source_line_id: null, item: { code: 'CAB', name: 'Cable 4mm', tag: null, unit: { code: 'm', whole_only: false } } },
  ] }));
  renderPage();
  expect(await screen.findByText('Client supplied')).toBeInTheDocument();
  expect(screen.getAllByTestId('stock-item-tag')).toHaveLength(1);
});

it('D4 a receipt line shows how much passed and how much was rejected, and why; a line with no check shows nothing extra', async () => {
  documents.get.mockResolvedValue(detail({ kind: 'receive', number: 'GR-1', lines: [
    { id: 'l1', line_no: 1, item_id: 'i1', quantity: '10', counted_quantity: null, expected_quantity: null, direction: null, boq_item_id: null, source_line_id: null, qty_rejected: '2', reject_note: 'cracked', item: { code: 'CEM', name: 'Cement 50kg', tag: null, unit: { code: 'bag', whole_only: true } } },
    { id: 'l2', line_no: 2, item_id: 'i2', quantity: '5', counted_quantity: null, expected_quantity: null, direction: null, boq_item_id: null, source_line_id: null, qty_rejected: null, reject_note: null, item: { code: 'CAB', name: 'Cable 4mm', tag: null, unit: { code: 'm', whole_only: false } } },
  ] }));
  renderPage();
  expect(await screen.findByText(/passed 8/)).toBeInTheDocument();
  expect(screen.getByText(/rejected 2: cracked/)).toBeInTheDocument();
  expect(screen.getAllByText(/passed/)).toHaveLength(1);
});

it('lets other readers see attachments without giving them upload controls', async () => {
  documents.get.mockResolvedValue(detail({ created_by: 'another-user' }));
  files.list.mockResolvedValue([{ id: 'f1', file_path: 'org-1/d1/f1/slip.pdf', label: 'Slip', uploaded_by: 'me', created_at: '2026-10-30T03:00:00Z', archived_at: null }]);
  renderPage('Engineer');
  await screen.findByText('ISS-1');
  await userEvent.click(screen.getByRole('button', { name: 'Attachments' }));
  expect(await screen.findByRole('button', { name: 'Slip' })).toBeInTheDocument();
  expect(screen.queryByLabelText('Choose file')).not.toBeInTheDocument();
});

describe('StockDocumentDetail record header', () => {
  it('shows the held line for a draft: who holds it and what happens next', async () => {
    documents.get.mockResolvedValue(detail({ status: 'Draft', posted_at: null, posted_by: null }));
    renderPage('Engineer');
    const header = await screen.findByTestId('record-header');
    expect(await within(header).findByTestId('record-holder-line')).toHaveTextContent('Held by Eka Engineer. Next: post this document.');
  });

  it('#3852 a count with a difference is held by the roles that may post it, not by its author', async () => {
    documents.get.mockResolvedValue(countDraft());
    renderPage('Engineer');
    await waitFor(() => expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Held by Material Coordinator, Finance, Project Manager or Executive. Next: post this document. Its author cannot post it.'));
    expect(screen.queryByText(/Another person must post this/)).not.toBeInTheDocument();
  });

  it('#3852 a count with no difference stays with its author, who may post it', async () => {
    documents.get.mockResolvedValue(countDraft({ lines: [{ ...countDraft().lines[0], counted_quantity: '0' }] }));
    renderPage('Engineer');
    await waitFor(() => expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Held by Eka Engineer. Next: post this document.'));
    expect(screen.queryByText(/cannot post it|Another person/)).not.toBeInTheDocument();
  });

  it('#3852 a count does not guess its holder when the stock on hand cannot be read', async () => {
    documents.get.mockResolvedValue(countDraft());
    reports.onHand.mockRejectedValue(new Error('down'));
    renderPage('Engineer');
    await waitFor(() => expect(screen.getByTestId('record-holder-line')).toHaveTextContent('Could not load who holds this record.'));
  });

  it('says nobody holds a posted document', async () => {
    renderPage('Engineer');
    const header = await screen.findByTestId('record-header');
    expect(within(header).getByTestId('record-holder-line')).toHaveTextContent('Held by no one. No next step.');
  });

  it('keeps the warehouse and project in the key facts of the header', async () => {
    documents.get.mockResolvedValue(detail({ work_order_id: 'wo1', work_order: { id: 'wo1', wo_number: 'WO-1', title: 'Install' } }));
    renderPage('Engineer');
    const header = await screen.findByTestId('record-header');
    expect(within(header).getByText('Warehouse')).toBeVisible();
    expect(within(header).getByText('SITE-A')).toBeVisible();
    expect(within(header).getByRole('link', { name: 'Tower A' })).toHaveAttribute('href', '/projects/p1');
    expect(within(header).getByRole('link', { name: 'WO-1' })).toBeVisible();
  });

  it('names the hidden value once in the header line when prices are hidden', async () => {
    act(() => setPricesHidden(true));
    renderPage('Engineer');
    const header = await screen.findByTestId('record-header');
    expect(within(header).getByTestId('record-header-hidden-line')).toHaveTextContent('1 figure hidden for your role: Value · Ask an administrator for access');
  });

  it('draws no hidden-figure line when prices are visible', async () => {
    renderPage('Engineer');
    const header = await screen.findByTestId('record-header');
    expect(within(header).queryByTestId('record-header-hidden-line')).toBeNull();
  });
});
