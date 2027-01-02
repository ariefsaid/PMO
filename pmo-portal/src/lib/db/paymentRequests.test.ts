import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn(), remove: vi.fn(), sign: vi.fn(), from: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc, storage: { from: h.from } } }));

import { AppError } from '@/src/lib/appError';
import { MAX_FILE_BYTES } from '@/src/lib/paymentRequests/contract';
import { CLIENT_FUNCTIONS } from '@/src/lib/paymentRequests/contract.testkit';
import { accountingReferenceRepository } from '@/src/lib/repositories/accountingReferences';
import { paymentListRepository } from '@/src/lib/repositories/paymentLists';
import { paymentRequestRepository } from '@/src/lib/repositories/paymentRequests';

const requests = paymentRequestRepository;
const lists = paymentListRepository;
const references = accountingReferenceRepository;

/** One call of every method: the function it must call, and the exact arguments the database receives. */
const ANSWER_ID = 'answer-id';
const CALLS: [string, () => Promise<unknown>, string, Record<string, unknown>, unknown][] = [
  ['paymentRequests.saveSettings', () => requests.saveSettings({ enabled: true, nextNumber: 12 }), CLIENT_FUNCTIONS.paymentRequests.saveSettings, { p_enabled: true, p_next_number: 12 }, { enabled: true }],
  ['paymentRequests.readSettings', () => requests.readSettings(), CLIENT_FUNCTIONS.paymentRequests.readSettings, {}, { enabled: false }],
  ['paymentRequests.saveRequiredDocument', () => requests.saveRequiredDocument({ kind: 'goods', name: 'Invoice', minAmount: 5, taxDocument: true, id: 'd' }), CLIENT_FUNCTIONS.paymentRequests.saveRequiredDocument, { p_kind: 'goods', p_name: 'Invoice', p_min_amount: 5, p_tax_document: true, p_id: 'd' }, ANSWER_ID],
  ['paymentRequests.archiveRequiredDocument', () => requests.archiveRequiredDocument('d'), CLIENT_FUNCTIONS.paymentRequests.archiveRequiredDocument, { p_id: 'd' }, null],
  ['paymentRequests.list', () => requests.list({ group: 'mine' }, { rank: 2, at: 'x', id: 'y' }, 50), CLIENT_FUNCTIONS.paymentRequests.list, { p_filter: { group: 'mine' }, p_cursor: { rank: 2, at: 'x', id: 'y' }, p_limit: 50 }, { rows: [], counts: {}, paused: false, next_cursor: null }],
  ['paymentRequests.get', () => requests.get('r'), CLIENT_FUNCTIONS.paymentRequests.get, { p_request_id: 'r' }, { request: {}, steps: [], documents: [], files: [], events: [], may: {} }],
  ['paymentRequests.context', () => requests.context({ projectId: 'p', amount: 3 }), CLIENT_FUNCTIONS.paymentRequests.context, { p_project_id: 'p', p_amount: 3 }, { purchase: null, required_documents: [], channels: null, paused: false }],
  ['paymentRequests.saveDraft', () => requests.saveDraft({ amount: null }, { clientRequestId: 'c' }), CLIENT_FUNCTIONS.paymentRequests.saveDraft, { p_fields: { amount: null }, p_client_request_id: 'c' }, { id: 'r', documents: [] }],
  ['paymentRequests.attach', () => requests.attach({ requestId: 'r', path: 'o/r/f/a.pdf', name: 'a.pdf', size: 1, mime: 'application/pdf', documentIds: ['d'], replacesFileId: 'old' }), CLIENT_FUNCTIONS.paymentRequests.attach, { p_request_id: 'r', p_path: 'o/r/f/a.pdf', p_name: 'a.pdf', p_size: 1, p_mime: 'application/pdf', p_document_ids: ['d'], p_replaces_file_id: 'old' }, ANSWER_ID],
  ['paymentRequests.detach', () => requests.detach('d', 'f'), CLIENT_FUNCTIONS.paymentRequests.detach, { p_document_id: 'd', p_file_id: 'f' }, null],
  ['paymentRequests.send', () => requests.send('r'), CLIENT_FUNCTIONS.paymentRequests.send, { p_request_id: 'r' }, { id: 'r', status: 'waiting' }],
  ['paymentRequests.cancel', () => requests.cancel('r', 'double'), CLIENT_FUNCTIONS.paymentRequests.cancel, { p_request_id: 'r', p_reason: 'double' }, { id: 'r', status: 'cancelled' }],
  ['paymentRequests.decide', () => requests.decide({ stepId: 's', decision: 'approve', seen: 'h', taxType: 'pph23', taxAmount: 2 }), CLIENT_FUNCTIONS.paymentRequests.decide, { p_step_id: 's', p_decision: 'approve', p_seen: 'h', p_tax_type: 'pph23', p_tax_amount: 2 }, { request_id: 'r', status: 'waiting' }],
  ['paymentRequests.recordMatchLines', () => requests.recordMatchLines('r', [{ item_id: 'i', quantity: 1, rate: 2 }], 'h'), CLIENT_FUNCTIONS.paymentRequests.recordMatchLines, { p_request_id: 'r', p_lines: [{ item_id: 'i', quantity: 1, rate: 2 }], p_seen: 'h' }, 'h2'],
  ['paymentRequests.saveStepPeople', () => requests.saveStepPeople('tax', ['u'], []), CLIENT_FUNCTIONS.paymentRequests.saveStepPeople, { p_step: 'tax', p_user_ids: ['u'], p_expected_user_ids: [] }, { step: 'tax', user_ids: ['u'] }],
  ['paymentRequests.refreshHolders', () => requests.refreshHolders(), CLIENT_FUNCTIONS.paymentRequests.refreshHolders, {}, { updated: 0, stuck_request_ids: [] }],
  ['paymentRequests.takeOver', () => requests.takeOver('r'), CLIENT_FUNCTIONS.paymentRequests.takeOver, { p_request_id: 'r' }, null],
  ['paymentRequests.linkOrder', () => requests.linkOrder('r', 'p'), CLIENT_FUNCTIONS.paymentRequests.linkOrder, { p_request_id: 'r', p_procurement_id: 'p' }, { request_id: 'r', procurement_id: 'p' }],
  ['paymentRequests.moveRoute', () => requests.moveRoute('r', 'fast_track', 'port fee'), CLIENT_FUNCTIONS.paymentRequests.moveRoute, { p_request_id: 'r', p_handling: 'fast_track', p_reason: 'port fee' }, { request_id: 'r', handling: 'fast_track' }],
  ['paymentRequests.setFirstPaymentTax', () => requests.setFirstPaymentTax('b', 'pph4_2', 9), CLIENT_FUNCTIONS.paymentRequests.setFirstPaymentTax, { p_invoice_id: 'b', p_withheld_type: 'pph4_2', p_withheld_amount: 9 }, null],
  ['paymentRequests.fastTrackBills', () => requests.fastTrackBills(), CLIENT_FUNCTIONS.paymentRequests.fastTrackBills, {}, []],
  ['paymentRequests.billFiles', () => requests.billFiles('p'), CLIENT_FUNCTIONS.paymentRequests.billFiles, { p_procurement_id: 'p' }, []],
  ['paymentRequests.erpBillFacts', () => requests.erpBillFacts('r'), CLIENT_FUNCTIONS.paymentRequests.erpBillFacts, { p_request_id: 'r' }, { request_id: 'r', procurement_id: 'p', amount: 1 }],
  ['paymentRequests.importPreview', () => requests.importPreview([]), CLIENT_FUNCTIONS.paymentRequests.importPreview, { p_rows: [] }, []],
  ['paymentRequests.importSave', () => requests.importSave({ rows: [], batchId: 'b', allowedHosts: ['example.test'] }), CLIENT_FUNCTIONS.paymentRequests.importSave, { p_rows: [], p_batch_id: 'b', p_allowed_hosts: ['example.test'] }, { batch_id: 'b', rows: [] }],
  ['paymentRequests.importResult', () => requests.importResult('b'), CLIENT_FUNCTIONS.paymentRequests.importResult, { p_batch_id: 'b' }, { batch_id: 'b', created_at: '', created_by_name: null, rows: [], links: [], totals: [] }],
  ['paymentLists.create', () => lists.create('Friday', '2026-12-18'), CLIENT_FUNCTIONS.paymentLists.create, { p_title: 'Friday', p_planned_date: '2026-12-18' }, ANSWER_ID],
  ['paymentLists.addFromPurchases', () => lists.addFromPurchases('l', ['p']), CLIENT_FUNCTIONS.paymentLists.addFromPurchases, { p_list_id: 'l', p_purchase_ids: ['p'] }, { added: 1, skipped: [] }],
  ['paymentLists.addItems', () => lists.addItems('l', [{ source_kind: 'claim', source_id: 'c' }]), CLIENT_FUNCTIONS.paymentLists.addItems, { p_list_id: 'l', p_items: [{ source_kind: 'claim', source_id: 'c' }] }, { added: 1, skipped: [] }],
  ['paymentLists.remove', () => lists.remove('n', 'Withdrawn'), CLIENT_FUNCTIONS.paymentLists.remove, { p_line_id: 'n', p_comment: 'Withdrawn' }, null],
  ['paymentLists.move', () => lists.move('n', 2), CLIENT_FUNCTIONS.paymentLists.move, { p_line_id: 'n', p_position: 2 }, null],
  ['paymentLists.setDate', () => lists.setDate('n', null), CLIENT_FUNCTIONS.paymentLists.setDate, { p_line_id: 'n', p_planned_date: null }, null],
  ['paymentLists.setPlannedDate', () => lists.setPlannedDate('l', '2026-11-16'), CLIENT_FUNCTIONS.paymentLists.setPlannedDate, { p_list_id: 'l', p_planned_date: '2026-11-16' }, null],
  ['paymentLists.send', () => lists.send('l', 'u'), CLIENT_FUNCTIONS.paymentLists.send, { p_list_id: 'l', p_decider_id: 'u' }, { list_id: 'l', status: 'sent' }],
  ['paymentLists.recall', () => lists.recall('l'), CLIENT_FUNCTIONS.paymentLists.recall, { p_list_id: 'l' }, { list_id: 'l', status: 'recalled' }],
  ['paymentLists.decide', () => lists.decide('n', 'not_now', 'next week'), CLIENT_FUNCTIONS.paymentLists.decide, { p_line_id: 'n', p_decision: 'not_now', p_comment: 'next week' }, { line_id: 'n', list_id: 'l', status: 'sent' }],
  ['paymentLists.markRestPay', () => lists.markRestPay('l'), CLIENT_FUNCTIONS.paymentLists.markRestPay, { p_list_id: 'l' }, { list_id: 'l', status: 'decided', marked: 3 }],
  ['paymentLists.recordPayment', () => lists.recordPayment({ lineId: 'n', date: '2026-12-18', reference: 'TRX', amount: 10, openAmount: 12 }), CLIENT_FUNCTIONS.paymentLists.recordPayment, { p_line_id: 'n', p_date: '2026-12-18', p_reference: 'TRX', p_amount: 10, p_open_amount: 12 }, { payment_id: 'x', line_open_amount: 0, list_status: 'done' }],
  ['paymentLists.candidates', () => lists.candidates('l', 'alpha'), CLIENT_FUNCTIONS.paymentLists.candidates, { p_list_id: 'l', p_search: 'alpha' }, { rows: [], next_cursor: null }],
  ['paymentLists.list', () => lists.list(), CLIENT_FUNCTIONS.paymentLists.list, { p_limit: 200 }, { rows: [], paused: false, next_cursor: null }],
  ['paymentLists.get', () => lists.get('l'), CLIENT_FUNCTIONS.paymentLists.get, { p_list_id: 'l' }, { list: {}, lines: [], totals: {}, may: {} }],
  ['accountingReferences.set', () => references.set('bill', 'b', 'ACC-1'), CLIENT_FUNCTIONS.accountingReferences.set, { p_entity_type: 'bill', p_entity_id: 'b', p_reference: 'ACC-1' }, null],
  ['accountingReferences.importPreview', () => references.importPreview([]), CLIENT_FUNCTIONS.accountingReferences.importPreview, { p_rows: [] }, []],
  ['accountingReferences.importSave', () => references.importSave([]), CLIENT_FUNCTIONS.accountingReferences.importSave, { p_rows: [] }, []],
  ['accountingReferences.exportRows', () => references.exportRows('2026-12-01', '2026-12-31'), CLIENT_FUNCTIONS.accountingReferences.exportRows, { p_from: '2026-12-01', p_to: '2026-12-31' }, { rows: [], next_cursor: null }],
  ['accountingReferences.krCounts', () => references.krCounts('2026-12-01'), CLIENT_FUNCTIONS.accountingReferences.krCounts, { p_month: '2026-12-01' }, { month: '2026-12-01', from_request: 0, direct: 0, direct_payments: [] }],
];

beforeEach(() => {
  vi.clearAllMocks();
  h.from.mockReturnValue({ upload: h.upload, remove: h.remove, createSignedUrl: h.sign });
});

describe('the payment request repositories', () => {
  it('has one case for every function of the contract', () => {
    expect(CALLS.map(([, , name]) => name).sort()).toEqual(Object.values(CLIENT_FUNCTIONS).flatMap((group) => Object.values(group)).sort());
  });

  it.each(CALLS)('%s calls its function with the named arguments and returns the answer', async (_name, run, fn, args, answer) => {
    h.rpc.mockResolvedValue({ data: answer, error: null });
    const result = await run();
    expect(h.rpc).toHaveBeenCalledTimes(1);
    const [calledName, calledArgs] = h.rpc.mock.calls[0];
    expect(calledName).toBe(fn);
    // A key with the value undefined is not sent.
    expect(JSON.parse(JSON.stringify(calledArgs ?? {}))).toEqual(args);
    expect(result).toEqual(answer ?? undefined);
  });

  it.each(CALLS)('%s keeps the refusal code and the values of a refusal', async (_name, run) => {
    h.rpc.mockResolvedValue({ data: null, error: { message: 'PR_OFF: payment requests are not on', code: 'P0001', details: '{"name":"x"}' } });
    const error = await run().catch((reason: unknown) => reason);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ message: 'PR_OFF: payment requests are not on', code: 'P0001', details: '{"name":"x"}' });
  });

  it.each(CALLS.filter(([, , , , answer]) => answer !== null))('%s refuses an answer that has another shape', async (_name, run) => {
    h.rpc.mockResolvedValue({ data: 7, error: null });
    await expect(run()).rejects.toThrow('malformed');
  });
});

describe('a file of a request', () => {
  const file = (size = 3) => Object.defineProperty(new File(['abc'], 'Tax Invoice.PDF', { type: 'application/pdf' }), 'size', { value: size });

  it('uploads to the folder of the request, then records the file with its name, size and type', async () => {
    h.upload.mockResolvedValue({ error: null });
    h.rpc.mockResolvedValue({ data: ANSWER_ID, error: null });
    await expect(requests.upload({ orgId: 'org', requestId: 'req', file: file(), documentIds: ['d'] })).resolves.toBe(ANSWER_ID);
    expect(h.from).toHaveBeenCalledWith('payment-request-files');
    const path = h.upload.mock.calls[0][0] as string;
    expect(path).toMatch(/^org\/req\/[0-9a-f-]{36}\/tax-invoice\.pdf$/);
    expect(h.rpc).toHaveBeenCalledWith('payment_request_attach', expect.objectContaining({ p_request_id: 'req', p_path: path, p_name: 'Tax Invoice.PDF', p_size: 3, p_mime: 'application/pdf', p_document_ids: ['d'] }));
  });

  it('removes the uploaded object when the record is refused', async () => {
    h.upload.mockResolvedValue({ error: null });
    h.rpc.mockResolvedValue({ data: null, error: { message: 'PR_BAD_STATE: x', code: '23514' } });
    await expect(requests.upload({ orgId: 'org', requestId: 'req', file: file() })).rejects.toMatchObject({ message: 'PR_BAD_STATE: x' });
    expect(h.remove).toHaveBeenCalledWith([h.upload.mock.calls[0][0]]);
  });

  it('refuses a file above the limit, or of another type, before it uploads', async () => {
    await expect(requests.upload({ orgId: 'org', requestId: 'req', file: file(MAX_FILE_BYTES + 1) })).rejects.toThrow('PR_FILE_SIZE');
    await expect(requests.upload({ orgId: 'org', requestId: 'req', file: new File(['x'], 'run.exe') })).rejects.toThrow('File type not allowed');
    expect(h.upload).not.toHaveBeenCalled();
  });

  it('names the type first when a file is above the limit and of another type', async () => {
    const both = Object.defineProperty(new File(['x'], 'run.exe'), 'size', { value: MAX_FILE_BYTES + 1 });
    await expect(requests.upload({ orgId: 'org', requestId: 'req', file: both })).rejects.toThrow('File type not allowed (.exe)');
  });

  it('signs a link to open one file', async () => {
    h.sign.mockResolvedValue({ data: { signedUrl: 'https://files.example.test/a' }, error: null });
    await expect(requests.fileUrl('org/req/f/a.pdf')).resolves.toBe('https://files.example.test/a');
    expect(h.from).toHaveBeenCalledWith('payment-request-files');
  });
});
