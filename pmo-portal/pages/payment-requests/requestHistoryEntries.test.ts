import { describe, expect, it } from 'vitest';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { factOf, historyOf, type EventEntry } from './requestHistoryEntries';

const event = (id: string, kind: PaymentRequestDetail['events'][number]['kind'], minute: number, data: Record<string, string> = {}, comment: string | null = null): PaymentRequestDetail['events'][number] => ({
  id, kind, org_id: 'o', request_id: 'r', actor_id: 'u', actor_name: 'U', at: `2026-11-03T09:${String(minute).padStart(2, '0')}:00Z`, comment, data,
});

const references = { request: null, bill: null, payments: [], events: [] as PaymentRequestDetail['references']['events'] };

describe('the history of a request', () => {
  it('REQ-21 puts the newest first and gives each send its files', () => {
    const entries = historyOf({
      references, files: [{ id: 'f3' } as never], documents: [{ id: 'd1', name: 'Handover record', file_ids: ['f3'] } as never],
      events: [
        event('1', 'created', 1), event('2', 'file_added', 2, { file_id: 'f1', name: 'a.pdf' }), event('3', 'file_added', 3, { file_id: 'f2', name: 'b.pdf' }), event('4', 'sent', 4),
        event('5', 'step_returned', 5, { step: 'documents' }, 'No stamp'), event('6', 'file_added', 6, { file_id: 'f3', name: 'b2.pdf', replaces_file_id: 'f2' }), event('7', 'sent', 7),
        event('8', 'step_approved', 8, { step: 'documents' }), event('9', 'file_unlinked', 9),
      ],
    }, () => 2) as EventEntry[];
    expect(entries.map((e) => e.event.id)).toEqual(['8', '7', '5', '4']);
    expect(entries[0].step).toBe('documents');
    expect(entries[1]).toMatchObject({ again: true, files: 0, replaced: [{ name: 'Handover record', version: 2 }] });
    expect(entries[3]).toMatchObject({ again: false, files: 2, replaced: [] });
  });

  it('REQ-21 a newer version names the stored file that it replaced, also before the first send', () => {
    const file = (id: string, replaces_file_id: string | null = null) => ({ id, name: `${id}.pdf`, replaces_file_id }) as unknown as PaymentRequestDetail['files'][number];
    const files = [file('f1'), file('f2', 'f1'), file('f3', 'f2')];
    const entries = historyOf({ references, files, events: [
      event('1', 'file_added', 1, { file_id: 'f1' }), event('2', 'file_added', 2, { file_id: 'f2', replaces_file_id: 'f1' }), event('3', 'sent', 3), event('4', 'file_added', 4, { file_id: 'f3', replaces_file_id: 'f2' }),
    ] }, (f) => files.indexOf(f) + 1) as EventEntry[];
    expect(entries.map((e) => e.replaced)).toMatchObject([
      [{ name: 'f3.pdf', version: 3, before: { file: { id: 'f2' }, version: 2 } }], [{ name: 'f2.pdf', version: 2, before: { file: { id: 'f1' }, version: 1 } }],
    ]);
  });

  it('REQ-17 shows a new version before the request is sent again', () => {
    const entries = historyOf({ references, files: [], events: [event('1', 'sent', 1), event('2', 'file_added', 2, { name: 'b2.pdf', replaces_file_id: 'f1' })] }, () => 2) as EventEntry[];
    expect(entries.map((e) => e.event.id)).toEqual(['2', '1']);
  });

  it('S4-1 a change of an accounting reference stands at its time between the events', () => {
    const change = { id: 'c1', entity_type: 'bill' as const, old_reference: null, new_reference: 'GL-1', actor_name: 'U', at: '2026-11-03T09:02:00Z' };
    const entries = historyOf({ references: { ...references, events: [change] }, files: [], events: [event('1', 'sent', 1), event('3', 'paid', 3)] }, () => 2);
    expect(entries.map((entry) => factOf(entry).id)).toEqual(['3', 'c1', '1']);
  });

  it('tells the tax that the tax check decided, and a send on the fast track', () => {
    const [tax, sent] = historyOf({ references, files: [], events: [event('1', 'sent', 1, { handling: 'fast_track', handling_reason: 'Crane leaves' }), event('2', 'step_approved', 2, { step: 'tax', tax_type: 'pph23', tax_amount: '960000' })] }, () => 1) as EventEntry[];
    expect(tax.tax).toEqual({ type: 'pph23', amount: 960_000 });
    const [hidden] = historyOf({ references, files: [], events: [event('1', 'step_approved', 1, { step: 'tax', tax_type: 'pph23' })] }, () => 1) as EventEntry[];
    expect(hidden.tax).toEqual({ type: 'pph23', amount: null }); // a reader without the price right
    expect(sent).toMatchObject({ fast: true, fastReason: 'Crane leaves', tax: null });
  });
});
