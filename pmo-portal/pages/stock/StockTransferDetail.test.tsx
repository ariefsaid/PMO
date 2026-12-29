import { describe, it, expect, vi, beforeAll, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { jobTap, resetJobTap } from '@/src/test/jobTap';
import { MemoryRouter, Route, Routes } from 'react-router';
import React from 'react';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18next from 'i18next';
import stockEn from '@/public/locales/en/stock.json';
import stockId from '@/public/locales/id/stock.json';

const h = vi.hoisted(() => ({
  dn: true, keepsDest: true, supervised: [] as string[], confirmations: [] as unknown[], transfer: null as unknown, tags: [] as unknown[], items: [] as unknown[], itemIdsAsked: [] as string[][], timing: 'before_posting',
  transferAsked: vi.fn(), receive: vi.fn(), upload: vi.fn(), resolve: vi.fn(), recall: vi.fn(), record: vi.fn(),
  waiting: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn(), calls: [] as unknown[][] },
  confirm: { pending: false, error: false, fetching: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useOperationalWaitingRoute', async (orig) => {
  const actual = (await orig()) as Record<string, unknown>;
  return {
    ...actual,
    useOperationalWaitingRoute: (kind: string, recordId: string | undefined, enabled: boolean) => {
      h.waiting.calls.push([kind, recordId, enabled]);
      return h.waiting;
    },
  };
});
vi.mock('@/src/hooks/useStockTransfers', () => ({
  useStockTransfer: (id?: string) => (h.transferAsked(id), { isPending: false, isError: false, data: h.transfer, refetch: vi.fn() }),
  useTransferConfirmations: () => ({
    data: h.confirm.pending || h.confirm.error ? undefined : h.confirmations,
    isFetched: h.confirm.fetching || !h.confirm.pending, isPending: h.confirm.pending, isError: h.confirm.error, isFetching: h.confirm.fetching, refetch: h.confirm.refetch,
  }),
  useHandoverPhotoUrl: (path: string | null) => ({ data: path ? `https://signed/${path}` : undefined }),
  useTransferProofStatus: () => ({ data: null }),
  useTransferSettings: () => ({ data: { mode: 'two_step', proofTiming: h.timing } }),
  useTransferRefresh: () => async () => [],
}));
vi.mock('@/src/hooks/useMaterialRequests', () => ({ useDeliveryNoteSettings: () => ({ data: { enabled: h.dn, signatureBlocks: [] } }) }));
vi.mock('@/src/hooks/useStock', () => ({ useMySupervisedSites: () => ({ data: h.supervised }), useMyStockLocations: () => ({ ids: new Set<string>(), keeps: (id?: string | null) => h.keepsDest && id === 'w2', keepsAny: true, isError: false, isPending: false, refetch: () => undefined }), useStockItems: () => { throw new Error('the whole catalogue must not be read'); }, useStockItemsByIds: (ids: string[]) => { h.itemIdsAsked.push(ids); return { data: h.items }; }, useStockUnits: () => ({ data: [] }), useStockWarehouses: () => ({ data: [{ id: 'w1', name: 'Central store' }, { id: 'w2', name: 'Site one' }] }) }));
vi.mock('@/src/hooks/useStockSiteWork', () => ({ useStockTags: () => ({ data: h.tags }) }));
vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => ({ data: [{ id: 'me', full_name: 'Dest Keeper' }] }) }));
const nameLookup = vi.hoisted(() => vi.fn(() => ({ data: [{ id: 'me', full_name: 'Dest Keeper' }] })));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: nameLookup }));
vi.mock('@/src/lib/repositories/stockTransfers', () => ({
  stockTransfersRepository: { receive: h.receive, resolveShortfall: h.resolve, recall: h.recall, recordHandover: h.record, photos: { upload: h.upload } },
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', full_name: 'Dest Keeper' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import StockTransferDetail from './StockTransferDetail';

const line = (extra: Record<string, unknown> = {}) => ({ id: 'l1', lineNo: 1, itemId: 'i1', qtySent: '10.000', qtyCounted: null, qtyAccepted: null, qtyRejected: null, rejectReason: null, qualityResult: null, shortResolution: null, shortReason: null, ...extra });
const transfer = (extra: Record<string, unknown> = {}) => ({ id: 't1', number: 'TST-1', fromWarehouseId: 'w1', toWarehouseId: 'w2', transitWarehouseId: 'w3', workOrderId: null, toUserId: null, note: null, status: 'Sent', sentBy: 'someone', sentAt: '2026-11-20T08:00:00Z', receivedBy: null, receivedAt: null, cancelReason: null, lines: [line()], ...extra });

beforeAll(() => { i18next.addResourceBundle('en', 'stock', stockEn, true, true); });
beforeEach(() => {
  vi.clearAllMocks();
  h.itemIdsAsked.length = 0;
  h.waiting.data = undefined; h.waiting.isPending = false; h.waiting.isError = false; h.waiting.refetch.mockReset(); h.waiting.calls.length = 0;
  h.transfer = transfer(); h.keepsDest = true; h.supervised = []; h.confirmations = []; h.tags = []; h.timing = 'before_posting'; h.dn = true;
  h.confirm = { pending: false, error: false, fetching: false, refetch: vi.fn() };
  h.items = [{ id: 'i1', code: 'PIPE', name: 'Pipe', tag_id: null, needs_quality_check: false }];
  h.receive.mockResolvedValue(undefined);
  h.upload.mockImplementation(async (_o: string, _t: string, _c: string, kind: string) => `org-1/t1/c1/${kind}.jpg`);
});
const page = (id = 't1') => <ToastProvider><MemoryRouter initialEntries={[`/stock/transfers/${id}`]}><Routes><Route path="/stock/transfers/:transferId" element={<StockTransferDetail />} /></Routes></MemoryRouter></ToastProvider>;
const renderPage = () => render(page());
const photo = () => new File(['x'], 'p.jpg', { type: 'image/jpeg' });

describe('StockTransferDetail handover photos (F10)', () => {
  it('F10 each recorded confirmation shows the photos taken at it: goods, person, paper', async () => {
    h.transfer = transfer({ status: 'Received' });
    h.confirmations = [{ id: 'c1', transferId: 't1', stage: 'receive', proofType: 'in_app', signerKind: 'user', signerName: 'Dest Keeper', recordedBy: 'me', confirmedAt: '2026-11-20T09:00:00Z', goodsPhotoPath: 'o/t1/c1/goods.jpg', signerPhotoPath: 'o/t1/c1/person.jpg', paperPhotoPath: null }];
    renderPage();
    const photos = await screen.findByTestId('handover-photos');
    expect(photos.querySelectorAll('img')).toHaveLength(2);
    expect(screen.getByAltText('Photo of the goods')).toHaveAttribute('src', 'https://signed/o/t1/c1/goods.jpg');
    expect(screen.getByAltText('Photo of the person receiving')).toBeInTheDocument();
    expect(screen.queryByAltText('Photo of the signed paper')).toBeNull();
  });
  it('#3733 a field account opens this page at the send address: it is no record, so nothing is read for it', () => {
    render(page('new'));
    expect(screen.getByRole('heading', { level: 1, name: 'Stock transfer not found' })).toBeInTheDocument();
    expect(h.transferAsked).not.toHaveBeenCalled();
    expect(h.itemIdsAsked).toHaveLength(0);
  });
  it('reads only the items on the transfer lines, never the whole catalogue', () => {
    h.transfer = transfer();
    renderPage();
    expect(h.itemIdsAsked.length).toBeGreaterThan(0);
    expect(new Set(h.itemIdsAsked.at(-1))).toEqual(new Set((h.transfer as { lines: Array<{ itemId: string }> }).lines.map((l) => l.itemId)));
  });
  it('shows the transfer title separately from its number and leads with a recorded recall reason', () => {
    h.transfer = transfer({ status: 'Cancelled', cancelReason: 'Sent in error' });
    renderPage();
    const header = screen.getByTestId('record-header');
    const heading = within(header).getByRole('heading', { level: 1 });
    expect(heading).not.toHaveTextContent('TST-1');
    expect(within(header).getByText('TST-1')).toBeInTheDocument();
    expect(screen.getByText('Recalled: Sent in error').compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('T3 the transfer renders inside the record shell', async () => {
    h.transfer = transfer({ status: 'Received' });
    renderPage();
    const shell = await screen.findByTestId('record-shell');
    expect(shell).toHaveTextContent('TST-1');
    expect(nameLookup).toHaveBeenCalled();
  });
  it('F10 a confirmation with no photo shows none', async () => {
    h.confirmations = [{ id: 'c1', transferId: 't1', stage: 'receive', proofType: 'paper', signerKind: 'user', signerName: 'Dest Keeper', recordedBy: 'me', confirmedAt: '2026-11-20T09:00:00Z', goodsPhotoPath: null, signerPhotoPath: null, paperPhotoPath: null }];
    renderPage();
    await screen.findAllByText('Dest Keeper');
    expect(screen.queryByTestId('handover-photos')).toBeNull();
  });
});

describe('StockTransferDetail receive (AC-TST-024)', () => {
  it('AC-TST-024 counted and accepted start at the sent quantity, and an unflagged item has no quality choice', async () => {
    renderPage();
    expect(await screen.findByRole('textbox', { name: /^Counted/ })).toHaveValue('10.000');
    expect(screen.getByRole('textbox', { name: /^Accepted/ })).toHaveValue('10.000');
    expect(screen.queryByLabelText(/Quality check/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm receipt' })).toBeEnabled();
  });

  it('AC-TST-024 a short count says the shortfall stays in transit; rejecting part asks why; submit sends the count', async () => {
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    await userEvent.clear(counted); await userEvent.type(counted, '8');
    expect(screen.getByText(/2 short: it stays in transit/)).toBeInTheDocument();
    expect(screen.queryByLabelText(/Why is some rejected/)).not.toBeInTheDocument();
    const accepted = screen.getByRole('textbox', { name: /^Accepted/ });
    await userEvent.clear(accepted); await userEvent.type(accepted, '6');
    await userEvent.type(await screen.findByLabelText(/Why is some rejected/), 'dented');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledWith('t1', [{ lineId: 'l1', counted: '8', accepted: '6', rejectReason: 'dented', qualityResult: null }], null));
  });

  it.each([['id-ID', '8,5', '8.5'], ['en-US', '8.5', '8.5']])('%s: a counted quantity typed "%s" is sent as %s', async (numberLocale, typed, sent) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    await userEvent.clear(counted); await userEvent.type(counted, typed);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledWith('t1', [expect.objectContaining({ lineId: 'l1', counted: sent, accepted: sent })], null));
  });

  it.each([['id-ID', '10,000'], ['en-US', '10.000']])('%s: the stored sent quantity 10.000 is shown as "%s" and an untouched receipt confirms the same number', async (numberLocale, shown) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    expect(await screen.findByRole('textbox', { name: /^Counted/ })).toHaveValue(shown);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledWith('t1', [expect.objectContaining({ counted: '10', accepted: '10' })], null));
  });

  it.each([['id-ID', '8.5'], ['en-US', '8,5']])('%s: a counted quantity typed in the other convention ("%s") is refused at the field and blocks the receipt', async (numberLocale, typed) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    await userEvent.clear(counted); await userEvent.type(counted, typed);
    expect(screen.getByRole('button', { name: 'Confirm receipt' })).toBeDisabled();
    expect(counted).toBeInvalid();
    expect(h.receive).not.toHaveBeenCalled();
  });

  it('AC-TST-024 a flagged item needs a pass or fail, and a fail accepts nothing', async () => {
    h.items = [{ id: 'i1', code: 'PIPE', name: 'Pipe', tag_id: null, needs_quality_check: true }];
    renderPage();
    const submit = await screen.findByRole('button', { name: 'Confirm receipt' });
    expect(submit).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText(/Quality check/), 'fail');
    expect(screen.getByRole('textbox', { name: /^Accepted/ })).toHaveValue('0');
    await userEvent.type(await screen.findByLabelText(/Why is some rejected/), 'failed test');
    expect(submit).toBeEnabled();
  });

  it('AC-TST-025 a tag that needs a confirmation blocks receipt until both photos are taken, then sends the confirmation', async () => {
    h.tags = [{ id: 'g1', name: 'Client supplied', paper_required: false, proof_required: 'confirmation' }];
    h.items = [{ id: 'i1', code: 'PIPE', name: 'Pipe', tag_id: 'g1', needs_quality_check: false }];
    renderPage();
    const submit = await screen.findByRole('button', { name: 'Confirm receipt' });
    expect(submit).toBeDisabled();
    expect(screen.getByText(/Proof needed before receiving: Confirmed in PMO/)).toBeInTheDocument();
    await userEvent.upload(screen.getByLabelText('Photo of the goods'), photo());
    expect(submit).toBeDisabled();
    await userEvent.upload(screen.getByLabelText('Photo of the person receiving'), photo());
    expect(submit).toBeEnabled();
    await userEvent.click(submit);
    await waitFor(() => expect(h.receive).toHaveBeenCalled());
    const confirmation = h.receive.mock.calls[0][2];
    expect(confirmation).toMatchObject({ proof_type: 'in_app', signer_kind: 'account', stage: 'receive', goods_photo_path: 'org-1/t1/c1/goods.jpg', signer_photo_path: 'org-1/t1/c1/person.jpg' });
  });

  it('AC-TST-031 when proof may follow, receipt is not blocked and says the transfer stays proof outstanding', async () => {
    h.timing = 'may_follow';
    h.tags = [{ id: 'g1', name: 'Client supplied', paper_required: false, proof_required: 'confirmation' }];
    h.items = [{ id: 'i1', code: 'PIPE', name: 'Pipe', tag_id: 'g1', needs_quality_check: false }];
    renderPage();
    expect(await screen.findByRole('button', { name: 'Confirm receipt' })).toBeEnabled();
    expect(screen.getByText(/Proof may follow/)).toBeInTheDocument();
  });

  it('AC-TST-024 an open shortfall on a received transfer offers delivered and returned; write-off is for an Admin only', async () => {
    h.transfer = transfer({ status: 'Received', receivedBy: 'me', receivedAt: '2026-11-20T10:00:00Z', lines: [line({ qtyCounted: '7.000', qtyAccepted: '7.000', qtyRejected: '0.000' })] });
    renderPage();
    expect(await screen.findByRole('button', { name: 'It arrived' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send back' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Write off' })).not.toBeInTheDocument();
    // 3103: a shortfall takes a reason from the list before any outcome can be chosen.
    expect(screen.getByRole('button', { name: 'Send back' })).toBeDisabled();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /Why is it short/ }), 'Damaged');
    await userEvent.click(screen.getByRole('button', { name: 'Send back' }));
    await waitFor(() => expect(h.resolve).toHaveBeenCalledWith('l1', 'returned', '', 'damaged'));
  });

  it('AC-TST-024 quantities that arrive as JSON numbers (PostgREST numeric) render and submit as decimal strings', async () => {
    h.transfer = transfer({ lines: [line({ qtySent: 10 })] });
    renderPage();
    expect(await screen.findByRole('textbox', { name: /^Counted/ })).toHaveValue('10');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledWith('t1', [{ lineId: 'l1', counted: '10', accepted: '10', rejectReason: '', qualityResult: null }], null));
  });

  it('AC-TST-024 a received transfer with numeric counts renders its lines', async () => {
    h.transfer = transfer({ status: 'Received', receivedBy: 'me', receivedAt: '2026-11-20T10:00:00Z', lines: [line({ qtySent: 10, qtyCounted: 7, qtyAccepted: 7, qtyRejected: 0 })] });
    renderPage();
    expect(await screen.findByRole('button', { name: 'It arrived' })).toBeInTheDocument();
    expect(screen.getByText(/3 short/)).toBeInTheDocument();
  });

  it('AC-TST-024 the receive screen reads in Bahasa Indonesia too', () => {
    expect(stockId.transfers.receiveAction).toBe('Konfirmasi penerimaan');
    expect(stockId.handover.guestToggle).toBe('Penanda tangan tidak punya akun');
    expect(stockId.proof.outstanding).toBe('Bukti belum lengkap');
  });
});

describe('StockTransferDetail print (#1122 item 7)', () => {
  it('JOB-1122-7 a transfer offers "Print delivery note" when delivery notes are on, and not when they are off', async () => {
    const view = renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'Print delivery note' })).toBeInTheDocument();
    view.unmount();
    h.dn = false;
    renderPage();
    await screen.findByText('TST-1');
    expect(screen.queryByRole('link', { name: 'Print delivery note' })).not.toBeInTheDocument();
  });
});

describe('StockTransferDetail sender (#1122 item 1)', () => {
  it('offers print as a direct link and recall only to the sender while sent', async () => {
    h.transfer = transfer({ sentBy: 'me' });
    renderPage();
    expect(screen.getByRole('link', { name: 'Print delivery note' })).toHaveAttribute('href', '/stock/transfers/t1/print');
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('menuitem', { name: 'Recall' })).toBeInTheDocument();
  });

  it('does not offer recall to a receiver', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'More actions' }));
    expect(screen.queryByRole('menuitem', { name: 'Recall' })).not.toBeInTheDocument();
  });

  it('JOB-1122-1 the sender is not shown the receive form for their own shipment; they are told someone else counts it', async () => {
    h.transfer = transfer({ sentBy: 'me' });
    renderPage();
    expect(await screen.findByText(/someone else counts it on arrival/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Counted/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Confirm receipt' })).not.toBeInTheDocument();
  });

  it('JOB-1122-1 the named receiver (not a keeper, not the sender) is shown the receive form', async () => {
    h.transfer = transfer({ toUserId: 'me', sentBy: 'someone' });
    renderPage();
    expect(await screen.findByRole('textbox', { name: /^Counted/ })).toBeInTheDocument();
  });
});

describe('StockTransferDetail who it is assigned to (#1122 Waiting 3, AC-WAIT-072/073)', () => {
  it('reads the receipt route only while the transfer is Sent', () => {
    renderPage();
    expect(h.waiting.calls.at(-1)).toEqual(['transfer_receipt', 't1', true]);
    h.transfer = transfer({ status: 'Received', receivedBy: 'me', receivedAt: '2026-11-20T10:00:00Z' });
    renderPage();
    expect(h.waiting.calls.at(-1)).toEqual(['transfer_receipt', 't1', false]);
  });

  it('an unassigned transfer names the destination keeper with their actual role, never every senior role', async () => {
    h.transfer = transfer({ sentBy: 'someone', toUserId: null });
    h.waiting.data = { approvers: [{ id: 'keeper', name: 'Keeper Kasim', role: 'Engineer' }], routeKind: 'transfer_receipt' };
    renderPage();
    const line = await screen.findByTestId('transfer-waiting');
    expect(line).toHaveTextContent('Held by Keeper Kasim, Engineer. Next: receive and count the delivery.');
    expect(line.textContent).not.toMatch(/Admin|Finance|Executive/);
  });

  it('uses every actual role when the assigned people hold different ones', async () => {
    h.transfer = transfer({ sentBy: 'someone', toUserId: null });
    h.waiting.data = {
      approvers: [
        { id: 'keeper', name: 'Keeper Kasim', role: 'Engineer' },
        { id: 'other', name: 'Tono Store', role: 'Finance' },
      ],
      routeKind: 'transfer_receipt',
    };
    renderPage();
    const line = await screen.findByTestId('transfer-waiting');
    expect(line).toHaveTextContent('Held by Keeper Kasim or Tono Store, Engineer or Finance. Next: receive and count the delivery.');
  });

  it('never repeats the addressed receiver: the summary already names them', async () => {
    h.transfer = transfer({ sentBy: 'someone', toUserId: 'me' });
    h.waiting.data = { approvers: [{ id: 'me', name: 'Dest Keeper', role: 'Engineer' }], routeKind: 'transfer_receipt' };
    renderPage();
    expect(await screen.findByText(/Addressed to Dest Keeper/)).toBeInTheDocument();
    expect(screen.getByTestId('transfer-waiting')).toHaveTextContent(/^Held by Dest Keeper\. Next:/);
  });

  it('renders exactly the people the server named; the sender is excluded by the route, not re-filtered here', async () => {
    h.transfer = transfer({ sentBy: 'me', toUserId: null });
    h.waiting.data = { approvers: [{ id: 'keeper', name: 'Keeper Kasim', role: 'Engineer' }], routeKind: 'transfer_receipt' };
    renderPage();
    const line = await screen.findByTestId('transfer-waiting');
    expect(line).toHaveTextContent('Held by Keeper Kasim, Engineer.');
    expect(line.textContent).not.toContain('me');
  });

  it('says nothing when nobody is assigned and no keeper is known', () => {
    h.transfer = transfer({ sentBy: 'me', toUserId: null });
    h.waiting.data = { approvers: [], routeKind: 'transfer_receipt' };
    renderPage();
    expect(screen.getByTestId('transfer-waiting')).not.toHaveTextContent('Held by');
  });

  it('says nothing while the route is still being read', () => {
    h.transfer = transfer({ sentBy: 'me', toUserId: null });
    h.waiting.isPending = true;
    renderPage();
    expect(within(screen.getByTestId('transfer-waiting')).getByRole('status', { name: 'Loading holder' })).toBeInTheDocument();
  });

  it('offers a retry when the route could not be read, even when a receiver is addressed', async () => {
    h.transfer = transfer({ sentBy: 'me', toUserId: 'me' });
    h.waiting.isError = true;
    renderPage();
    await userEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(h.waiting.refetch).toHaveBeenCalled();
  });
});

it('AC-SITE-009 an addressed receiver supplies quality even when master items are unavailable', async () => {
 h.items=[];
 h.transfer=transfer({toUserId:'me',fromWarehouseName:'Bound origin',toWarehouseName:'Bound site',lines:[line({itemName:'Delivery goods · QC',needsQualityCheck:true})]});
 renderPage();
 expect(screen.getByText('Delivery goods · QC')).toBeVisible();
 expect(screen.getByText(/Bound origin/)).toBeVisible();
 expect(screen.getByText(/Bound site/)).toBeVisible();
 expect(screen.getByRole('button',{name:'Confirm receipt'})).toBeDisabled();
 await userEvent.selectOptions(screen.getByRole('combobox',{name:/Quality check/}),'pass');
 await userEvent.click(screen.getByRole('button',{name:'Confirm receipt'}));
 await waitFor(()=>expect(h.receive).toHaveBeenCalledWith('t1',[{lineId:'l1',counted:'10',accepted:'10',rejectReason:'',qualityResult:'pass'}],null));
});

it("keeps the recall reason open after a failed recall", async () => { h.transfer = transfer({sentBy: "me"}); h.recall.mockRejectedValue(new Error("offline")); renderPage(); await userEvent.click(screen.getByRole("button", {name: "More actions"})); await userEvent.click(screen.getByRole("menuitem", {name: "Recall"})); await userEvent.type(screen.getByRole("textbox", {name: /reason/i}), "Wrong destination"); await userEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", {name: "Recall"})); expect(await screen.findByRole("textbox", {name: /reason/i})).toHaveValue("Wrong destination"); });

describe('StockTransferDetail: the supervisor files, the keeper posts (2886)', () => {
  const supCount = { countedBy: 'sup', countedAt: '2026-11-20T09:00:00Z', lines: [{ lineId: 'l1', counted: '9', accepted: '9' }] };
  it('S1 a site supervisor who does not keep the site records a count, with no handover, and the keeper receives it', async () => {
    h.keepsDest = false; h.supervised = ['w2'];
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    await userEvent.clear(counted); await userEvent.type(counted, '9');
    expect(screen.queryByRole('button', { name: 'Confirm receipt' })).toBeNull();
    expect(screen.queryByText(/Confirm the handover/i)).toBeNull();
    expect(screen.getByText(/The keeper of this location, or the person the delivery is addressed to, receives it/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Record count' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledWith('t1', [{ lineId: 'l1', counted: '9', accepted: '9', rejectReason: '', qualityResult: null }], null));
    await waitFor(() => expect(document.body.textContent).toContain('Count recorded'));
  });
  it('S1 once counted, the supervisor sees the count on record instead of the form', async () => {
    h.keepsDest = false; h.supervised = ['w2']; h.transfer = transfer({ siteCounts: [{ ...supCount, countedBy: 'me' }] });
    renderPage();
    expect(await screen.findByText('Your count is on record. The keeper receives the delivery.')).toBeVisible();
    expect(screen.getByTestId('transfer-site-counts')).toHaveTextContent('Pipe · PIPE 9 / 10');
    expect(screen.queryByRole('button', { name: 'Record count' })).toBeNull();
  });
  it('S1 the keeper sees the supervisor\'s count and starts from it', async () => {
    h.transfer = transfer({ siteCounts: [supCount] });
    renderPage();
    expect(await screen.findByRole('textbox', { name: /^Counted/ })).toHaveValue('9');
    expect(screen.getByTestId('transfer-site-counts')).toHaveTextContent(/Counted on site by/);
    expect(screen.getByRole('button', { name: 'Confirm receipt' })).toBeEnabled();
  });
});

describe('StockTransferDetail recorded handovers while the read is pending or failed (3546)', () => {
  const NONE = 'No confirmation recorded yet.';
  it('a pending confirmation read shows a loading status, not the empty message, and the receipt stays usable', async () => {
    h.confirm.pending = true;
    renderPage();
    expect(await screen.findByText('Loading handover confirmations.')).toBeInTheDocument();
    expect(screen.queryByText(NONE)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
    expect(screen.getByRole('textbox', { name: /^Counted/ })).toHaveValue('10.000');
    expect(screen.getByRole('button', { name: 'Confirm receipt' })).toBeEnabled();
  });

  it('a failed confirmation read shows the failure with one Retry, not the empty message', async () => {
    h.confirm.error = true;
    renderPage();
    expect(await screen.findByText('Handover confirmations could not be loaded.')).toBeInTheDocument();
    expect(screen.queryByText(NONE)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Retry' })).toHaveLength(1);
    expect(screen.getByRole('textbox', { name: /^Counted/ })).toHaveValue('10.000');
  });

  it('Retry repeats the confirmation read once, keeps focus on Retry, and ignores a second activation while it runs', async () => {
    h.confirm.refetch.mockReturnValue(new Promise<void>(() => {}));
    h.confirm.error = true;
    const view = renderPage();
    const retry = await screen.findByRole('button', { name: 'Retry' });
    await userEvent.click(retry);
    h.confirm.error = false; h.confirm.pending = true; h.confirm.fetching = true;
    view.rerender(page());
    expect(retry).toHaveFocus();
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveAccessibleName(/trying again/i);
    await userEvent.keyboard('{Enter}');
    expect(h.confirm.refetch).toHaveBeenCalledTimes(1);
    h.confirm.pending = false; h.confirm.fetching = false; h.confirmations = [];
    view.rerender(page());
    await waitFor(() => expect(screen.getByText(NONE)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('a successful empty read still reports that no confirmation is recorded', async () => {
    h.confirmations = [];
    renderPage();
    expect(await screen.findByText(NONE)).toBeInTheDocument();
    expect(screen.queryByText('Loading handover confirmations.')).toBeNull();
  });
});

describe('StockTransferDetail E13 STO-3 and CF-SK-2 in the two-step transfer', () => {
  beforeEach(() => resetJobTap());

  it('starts once at the receiver\'s first count, and finishes when the receipt resolves', async () => {
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    expect(jobTap()).toEqual([]);
    await userEvent.clear(counted); await userEvent.type(counted, '8');
    expect(jobTap()).toEqual(['started:STO-3', 'started:CF-SK-2']);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(jobTap()).toEqual(['started:STO-3', 'started:CF-SK-2', 'done:STO-3', 'done:CF-SK-2']));
  });

  it('sends no done when the receipt rejects', async () => {
    h.receive.mockRejectedValueOnce(new Error('offline'));
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    await userEvent.clear(counted); await userEvent.type(counted, '8');
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledTimes(1));
    expect(jobTap()).toEqual(['started:STO-3', 'started:CF-SK-2']);
  });

  it('a count-only supervisor sends neither start nor done', async () => {
    h.keepsDest = false; h.supervised = ['w2'];
    renderPage();
    const counted = await screen.findByRole('textbox', { name: /^Counted/ });
    await userEvent.clear(counted); await userEvent.type(counted, '9');
    await userEvent.click(screen.getByRole('button', { name: 'Record count' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(document.body.textContent).toContain('Count recorded'));
    expect(jobTap()).toEqual([]);
  });

  it('a receiver who confirms the default counts still sends start then done', async () => {
    renderPage();
    await screen.findByRole('textbox', { name: /^Counted/ });
    expect(jobTap()).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Confirm receipt' }));
    await waitFor(() => expect(h.receive).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(jobTap()).toEqual(['started:STO-3', 'started:CF-SK-2', 'done:STO-3', 'done:CF-SK-2']));
  });
});

describe('StockTransferDetail record header', () => {
  it('names who holds a sent transfer and the next step, with the route retry beside it', async () => {
    h.transfer = transfer({ sentBy: 'me', toUserId: 'me' });
    h.waiting.isError = true;
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(within(header).getByTestId('transfer-waiting')).getByRole('button', { name: 'Retry' })).toBeVisible();
  });

  it('says nobody holds a received transfer with nothing short', () => {
    h.transfer = transfer({ status: 'Received', receivedBy: 'me', receivedAt: '2026-11-20T10:00:00Z', lines: [line({ qtyCounted: '10.000', qtyAccepted: '10.000', qtyRejected: '0' })] });
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByTestId('transfer-waiting')).toHaveTextContent('Held by no one. No next step.');
  });

  it('keeps the received line, proof and note in the header and the four key facts', () => {
    h.transfer = transfer({ status: 'Received', receivedBy: 'me', receivedAt: '2026-11-20T10:00:00Z', note: 'Gate 2', toUserId: 'me', lines: [line({ qtyCounted: '10.000', qtyAccepted: '10.000', qtyRejected: '0' })] });
    renderPage();
    const header = screen.getByTestId('record-header');
    expect(within(header).getByText('Central store')).toBeVisible();
    expect(within(header).getByText('Site one')).toBeVisible();
    expect(within(header).getByText(/Addressed to Dest Keeper/)).toBeVisible();
    expect(within(header).getByText(/Gate 2/)).toBeVisible();
    expect(within(header).getByText(/Received by Dest Keeper/)).toBeVisible();
  });

  it('QA PMO-014: the reference letter links to the document, and is plain text for a reader who may not open it', () => {
    h.transfer = transfer({ referenceLabel: 'SK-014 · Pipe move order', referenceDocument: { id: 'd1', projectId: 'p1' } });
    const view = renderPage();
    expect(within(screen.getByTestId('record-header')).getByRole('link', { name: 'SK-014 · Pipe move order' })).toHaveAttribute('href', '/projects/p1/documents?open=d1');
    view.unmount();
    h.transfer = transfer({ referenceLabel: 'SK-014 · Pipe move order' });
    renderPage();
    expect(within(screen.getByTestId('record-header')).getByText(/Reference document: SK-014 · Pipe move order/)).toBeVisible();
    expect(screen.queryByRole('link', { name: /SK-014/ })).not.toBeInTheDocument();
  });

  it('#3866: the receiver sees the work order and the material request as links', () => {
    h.transfer = transfer({ workOrderId: 'wo1', workOrderLabel: 'WO-014 · Tower base', materialRequestId: 'mr1', materialRequestNumber: 'MR-0031' });
    renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getByText('Work order')).toBeVisible();
    expect(header.getByRole('link', { name: 'WO-014 · Tower base' })).toHaveAttribute('href', '/work-orders/wo1');
    expect(header.getByText('Material request')).toBeVisible();
    expect(header.getByRole('link', { name: 'MR-0031' })).toHaveAttribute('href', '/material-requests/mr1');
  });

  it('#3866: a record the reader may not see shows the fixed line and no link; a transfer without them shows neither fact', () => {
    h.transfer = transfer({ workOrderId: 'wo1', materialRequestId: 'mr1' });
    const view = renderPage();
    const header = within(screen.getByTestId('record-header'));
    expect(header.getAllByText('Not visible to your role')).toHaveLength(2);
    expect(header.queryByRole('link', { name: /WO-|MR-/ })).not.toBeInTheDocument();
    view.unmount();
    h.transfer = transfer();
    renderPage();
    expect(screen.queryByText('Work order')).not.toBeInTheDocument();
    expect(screen.queryByText('Material request')).not.toBeInTheDocument();
  });

  it('draws no hidden-figure line: a transfer carries no figure that a role can hide', () => {
    renderPage();
    expect(within(screen.getByTestId('record-header')).queryByTestId('record-header-hidden-line')).toBeNull();
  });
});
