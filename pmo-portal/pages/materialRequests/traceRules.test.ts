import { describe, expect, it } from 'vitest';
import { lateDaysOf, lineDelivery, traceRequest, type TraceDocument } from './traceRules';

const toDay = (iso: string) => iso.slice(0, 10);
const ev = (createdAt: string) => ({ id: createdAt, action: 'x', fromStatus: null, toStatus: null, stepPosition: null, actorId: null, actedFor: null, reason: null, createdAt });
const base = { neededBy: '2026-12-10', transferDocumentId: null, transferCancelled: false, createdAt: '2026-12-01T03:00:00Z', events: [ev('2026-12-01T03:00:00Z'), ev('2026-12-04T09:00:00Z')] };
const doc = (status: TraceDocument['status'], qty: string, postedAt: string | null = null): TraceDocument => ({ status, posted_at: postedAt, lines: [{ item_id: 'cem', quantity: qty }] });

describe('traceRequest', () => {
  it('names the approver as holder since the last event, with days waiting and days late', () => {
    expect(traceRequest({ ...base, status: 'pending' }, null, '2026-12-16', toDay))
      .toEqual({ holder: 'approver', stage: 'approval', sinceDay: '2026-12-04', daysWaiting: 12, lateDays: 6 });
  });

  it('hands an approved request without a posted transfer to the stock keeper', () => {
    expect(traceRequest({ ...base, status: 'approved' }, null, '2026-12-05', toDay)).toMatchObject({ holder: 'keeper', stage: 'send', daysWaiting: 1, lateDays: null });
    expect(traceRequest({ ...base, status: 'approved', transferDocumentId: 'd' }, doc('Draft', '40'), '2026-12-05', toDay)).toMatchObject({ holder: 'keeper', stage: 'send' });
  });

  it('is done once the transfer is posted, dated by the posting, and never late', () => {
    expect(traceRequest({ ...base, status: 'fulfilled', transferDocumentId: 'd' }, doc('Posted', '40', '2026-12-12T02:00:00Z'), '2026-12-16', toDay))
      .toEqual({ holder: 'done', stage: 'receive', sinceDay: '2026-12-12', daysWaiting: null, lateDays: null });
  });

  it('is with the requester as a draft and holds nobody once rejected or withdrawn', () => {
    expect(traceRequest({ ...base, status: 'draft' }, null, '2026-12-04', toDay)).toMatchObject({ holder: 'requester', stage: 'request', daysWaiting: 0, lateDays: null });
    expect(traceRequest({ ...base, status: 'rejected' }, null, '2026-12-16', toDay)).toMatchObject({ holder: 'stopped', daysWaiting: null, lateDays: null });
    expect(traceRequest({ ...base, status: 'cancelled' }, null, '2026-12-16', toDay)).toMatchObject({ holder: 'stopped', lateDays: null });
  });

  it('is not late on its needed-by day', () => {
    expect(traceRequest({ ...base, status: 'pending' }, null, '2026-12-10', toDay).lateDays).toBeNull();
  });
});

describe('lineDelivery', () => {
  const line = { itemId: 'cem', quantity: 60 };
  it('shows nothing without a live transfer', () => {
    expect(lineDelivery(line, null)).toEqual({ onDocument: null, outstanding: null, state: 'none' });
    expect(lineDelivery(line, doc('Cancelled', '60'))).toEqual({ onDocument: null, outstanding: null, state: 'none' });
  });
  it('shows the draft quantity as still to send, with no outstanding yet', () => {
    expect(lineDelivery(line, doc('Draft', '40'))).toEqual({ onDocument: 40, outstanding: null, state: 'toSend' });
  });
  it('names a short, full and over delivery once posted', () => {
    expect(lineDelivery(line, doc('Posted', '40'))).toEqual({ onDocument: 40, outstanding: 20, state: 'short' });
    expect(lineDelivery(line, doc('Posted', '60'))).toEqual({ onDocument: 60, outstanding: 0, state: 'full' });
    expect(lineDelivery(line, doc('Posted', '65'))).toEqual({ onDocument: 65, outstanding: 0, state: 'over' });
  });
  it('adds every document line of the item and ignores other items', () => {
    const d: TraceDocument = { status: 'Posted', posted_at: null, lines: [{ item_id: 'cem', quantity: '20.5' }, { item_id: 'cem', quantity: '19.5' }, { item_id: 'rebar', quantity: '9' }] };
    expect(lineDelivery(line, d)).toEqual({ onDocument: 40, outstanding: 20, state: 'short' });
  });
  it('treats an item missing from a posted document as nothing delivered', () => {
    expect(lineDelivery({ itemId: 'sand', quantity: 3 }, doc('Posted', '60'))).toEqual({ onDocument: 0, outstanding: 3, state: 'short' });
  });
});

describe('lateDaysOf', () => {
  it('counts days past needed-by only for open requests', () => {
    expect(lateDaysOf('approved', '2026-12-10', '2026-12-13')).toBe(3);
    expect(lateDaysOf('pending', '2026-12-10', '2026-12-10')).toBeNull();
    expect(lateDaysOf('fulfilled', '2026-12-01', '2026-12-13')).toBeNull();
    expect(lateDaysOf('rejected', '2026-12-01', '2026-12-13')).toBeNull();
  });
});
