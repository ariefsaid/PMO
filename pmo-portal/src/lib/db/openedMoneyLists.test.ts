import { beforeEach, describe, expect, it, vi } from 'vitest';

/** #3798: every form that replaces a money list sends the copy it opened; a caller that sends none stays unchecked (OD-SAV-1). */
const h = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc: h.rpc } }));
import { saveJournalDraft } from './journals';
import { prepareSubcontractAcceptance, setPoLines } from './subcontracts';
import { recordBillMatchLines, recordReceiptMatchLines } from './threeWayMatch';
import { prepareWorkOrderAcceptance } from './workOrderAcceptances';
import { setSharedSplit } from './workOrderFinance';

const at = '2026-12-01T03:04:05.123456+00:00';
const journal = { id: 'j', kind: 'fee' as const, date: '2026-12-01', memo: 'm', lines: [] };
const acceptance = { acceptanceDate: '2026-12-01', lines: [], documentId: null, note: null, acceptanceId: 'a' };
const match = [{ itemId: 'i', quantity: '1.5', rate: '2' }];
const CASES: Array<[string, string, unknown, (opened: boolean) => Promise<unknown>]> = [
  ['save_journal_draft', 'p_expected_updated_at', at, (o) => saveJournalDraft({ ...journal, ...(o ? { openedUpdatedAt: at } : {}) })],
  ['prepare_subcontract_acceptance', 'p_expected_prepared_at', at, (o) => prepareSubcontractAcceptance({ poId: 'p', ...acceptance, ...(o ? { openedPreparedAt: at } : {}) })],
  ['prepare_work_order_acceptance', 'p_expected_prepared_at', at, (o) => prepareWorkOrderAcceptance({ workOrderId: 'w', isFinal: false, ...acceptance, ...(o ? { openedPreparedAt: at } : {}) })],
  ['set_subcontract_po_lines', 'p_expected_line_ids', ['l1'], (o) => setPoLines('p', [], o ? ['l1'] : undefined)],
  ['record_receipt_match_lines', 'p_expected_lines', [{ item_id: 'i', quantity: '1.5' }], (o) => recordReceiptMatchLines('r', [], o ? match : undefined)],
  ['record_bill_match_lines', 'p_expected_lines', [{ item_id: 'i', quantity: '1.5', rate: '2' }], (o) => recordBillMatchLines('b', [], o ? match : undefined)],
  ['set_shared_cost_split', 'p_expected_split', [{ work_order_id: 'w', percent: '100' }], (o) => setSharedSplit('p', [], o ? [{ workOrderId: 'w', percent: '100' }] : undefined)],
];

describe('money lists send the copy the person opened', () => {
  beforeEach(() => h.rpc.mockReset().mockImplementation((name: string) => Promise.resolve({ data: name === 'record_bill_match_lines' ? { status: 'matched', lines: [] } : 'id-1', error: null })));
  it.each(CASES)('%s sends %s', async (name, key, value, call) => {
    await call(true);
    expect(h.rpc).toHaveBeenLastCalledWith(name, expect.objectContaining({ [key]: value }));
    await call(false);
    expect(h.rpc.mock.lastCall?.[1]).not.toHaveProperty(key);
  });
  it('an opened list that was empty is still sent, so a colleague\'s first save is seen', async () => {
    await setPoLines('p', [], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_line_ids: [] });
    await setSharedSplit('p', [], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_split: [] });
    await recordReceiptMatchLines('r', [], []);
    expect(h.rpc.mock.lastCall?.[1]).toMatchObject({ p_expected_lines: [] });
  });
});
