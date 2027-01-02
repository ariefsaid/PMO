import { describe, expect, it } from 'vitest';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { historyOf } from './requestHistoryEntries';

const event = (id: string, kind: PaymentRequestDetail['events'][number]['kind'], minute: number, data: Record<string, string> = {}, comment: string | null = null): PaymentRequestDetail['events'][number] => ({
  id, kind, org_id: 'o', request_id: 'r', actor_id: 'u', actor_name: 'U', at: `2026-11-03T09:${String(minute).padStart(2, '0')}:00Z`, comment, data,
});

describe('the history of a request', () => {
  it('REQ-21 puts the newest first and gives each send its files', () => {
    const entries = historyOf({
      files: [{ id: 'f3' } as never], documents: [{ id: 'd1', name: 'Handover record', file_ids: ['f3'] } as never],
      events: [
        event('1', 'created', 1), event('2', 'file_added', 2, { file_id: 'f1', name: 'a.pdf' }), event('3', 'file_added', 3, { file_id: 'f2', name: 'b.pdf' }), event('4', 'sent', 4),
        event('5', 'step_returned', 5, { step: 'documents' }, 'No stamp'), event('6', 'file_added', 6, { file_id: 'f3', name: 'b2.pdf', replaces_file_id: 'f2' }), event('7', 'sent', 7),
        event('8', 'step_approved', 8, { step: 'documents' }), event('9', 'file_unlinked', 9),
      ],
    }, () => 2);
    expect(entries.map((e) => e.event.id)).toEqual(['8', '7', '5', '4']);
    expect(entries[0].step).toBe('documents');
    expect(entries[1]).toMatchObject({ again: true, files: 0, replaced: [{ name: 'b2.pdf', document: 'Handover record', version: 2 }] });
    expect(entries[3]).toMatchObject({ again: false, files: 2, replaced: [] });
  });

  it('REQ-17 shows a new version before the request is sent again', () => {
    const entries = historyOf({ files: [], documents: [], events: [event('1', 'sent', 1), event('2', 'file_added', 2, { name: 'b2.pdf', replaces_file_id: 'f1' })] }, () => 2);
    expect(entries.map((e) => e.event.id)).toEqual(['2', '1']);
  });

  it('tells the tax that the tax check decided, and a send on the fast track', () => {
    const [tax, sent] = historyOf({ files: [], documents: [], events: [event('1', 'sent', 1, { handling: 'fast_track', handling_reason: 'Crane leaves' }), event('2', 'step_approved', 2, { step: 'tax', tax_type: 'pph23', tax_amount: '960000' })] }, () => 1);
    expect(tax.tax).toEqual({ type: 'pph23', amount: 960_000 });
    expect(sent).toMatchObject({ fast: true, fastReason: 'Crane leaves', tax: null });
  });
});
