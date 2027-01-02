import { describe, expect, it } from 'vitest';
import type { TFunction } from 'i18next';
import type { PaymentRequestListRow } from '@/src/lib/paymentRequests/contract';
import { groupOfRequest, orderRequests, pageBadge, requestBadge } from './requestState';

const t = ((key: string) => key.replace('paymentRequests:', '')) as unknown as TFunction;
const row = (id: string, over: Partial<PaymentRequestListRow> = {}): PaymentRequestListRow => ({
  id, number: id, status: 'waiting', origin: 'native', handling: 'normal', description: id, doc_kind: 'goods', invoice_number: null, supplier_id: null, supplier_name: null, project_id: null, project_name: null,
  procurement_id: null, requester_id: null, requester_name: null, amount: 1, currency: 'IDR', sent_at: '2026-11-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z', wanted_payment_date: null,
  waiting: [{ step: 'tax', opened_at: '2026-11-02T00:00:00Z', holders: [{ id: 'other', name: 'Other' }] }], stuck: false, payment_state: null, ...over,
});
const mine = (day: number) => [{ step: 'tax' as const, opened_at: `2026-11-0${day}T00:00:00Z`, holders: [{ id: 'me', name: 'Me' }] }];

describe('where a request stands', () => {
  it('REQ-21 groups by who acts next', () => {
    expect(groupOfRequest(row('a', { waiting: mine(1) }), 'me')).toBe('for_me');
    expect(groupOfRequest(row('a'), 'me')).toBe('for_others');
    expect(groupOfRequest(row('a', { waiting: [] }), 'me')).toBe('for_others');
    expect((['returned', 'approved', 'imported', 'draft', 'cancelled', 'rejected'] as const).map((status) => groupOfRequest(row('a', { status, waiting: [] }), 'me'))).toEqual(['returned', 'approved', 'approved', 'draft', 'closed', 'closed']);
  });

  it('REQ-09 puts the fast track first, then urgent, then the longest wait', () => {
    const rows = [row('others', { handling: 'fast_track' }), row('new', { waiting: mine(5) }), row('old', { waiting: mine(3) }), row('urgent', { waiting: mine(6), handling: 'urgent' }), row('fast', { waiting: mine(7), handling: 'fast_track' })];
    expect(orderRequests(rows, 'me').map((r) => r.id)).toEqual(['fast', 'urgent', 'old', 'new', 'others']);
  });

  it('names the state in one badge', () => {
    const badge = (over: Partial<PaymentRequestListRow>) => { const r = row('a', over); return requestBadge({ status: r.status, waiting: r.waiting, paymentState: r.payment_state }, t); };
    expect(badge({})).toEqual({ variant: 'warn', label: 'state.checked' });
    expect(badge({ waiting: [{ step: 'finance', opened_at: '', holders: [] }] }).label).toBe('step.finance');
    expect(badge({ status: 'approved', waiting: [] })).toEqual({ variant: 'neutral', label: 'state.waitingPayment' });
    expect(badge({ status: 'approved', waiting: [], payment_state: 'paid' })).toEqual({ variant: 'won', label: 'paymentState.paid' });
    expect(badge({ status: 'rejected', waiting: [] }).variant).toBe('lost');
  });

  it('the page names who acts, and a phone names the step to the person who decides', () => {
    const badge = (over: object = {}) => pageBadge({ status: 'waiting', waiting: [{ step: 'finance' }], paymentState: null, paused: false, creatingInvoice: false, phoneStep: undefined, ...over }, t).label;
    expect(badge()).toBe('status.waiting');
    expect(badge({ phoneStep: 'finance' })).toBe('step.finance');
    expect(badge({ waiting: [{ step: 'fast_track' }] })).toBe('state.waitingCheck');
    expect(badge({ waiting: [{ step: 'fast_track' }], phoneStep: 'fast_track' })).toBe('state.waitingYou');
    expect(badge({ paused: true })).toBe('state.paused');
    expect(badge({ status: 'approved', waiting: [], creatingInvoice: true })).toBe('state.creatingInvoice');
  });
});
