import { beforeAll, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import i18next from 'i18next';
import paymentListsEn from '@/public/locales/en/paymentLists.json';
import paymentRequestsEn from '@/public/locales/en/paymentRequests.json';
import refusalsEn from '@/public/locales/en/refusals.json';
import type { PaymentListDetail, PaymentListLine, PaymentListIndexRow, PaymentListStatus } from '@/src/lib/paymentRequests/contract';

// The build writes the English words into the code. A unit test has no build, so it loads the same files.
beforeAll(() => {
  i18next.addResourceBundle('en', 'paymentLists', paymentListsEn, true, true);
  i18next.addResourceBundle('en', 'paymentRequests', paymentRequestsEn, true, true);
  i18next.addResourceBundle('en', 'refusals', refusalsEn, true, true);
});

/** One bill line. Every name here is made up. */
export function line(n: number, over: Partial<PaymentListLine> = {}): PaymentListLine {
  return {
    id: `l${n}`, position: n, planned_date: null, decision: null, comment: null, active: true, paid_at: null, reference: null, paid_amount: 0, pay_refusal: null,
    source_kind: 'bill', source_id: `b${n}`, title: `Bill ${n}`, payee_name: `Supplier ${n}`, procurement_id: `p${n}`, procurement_code: `PR-${n}`,
    project_id: 'east', project_name: 'East plant', payment_channel_id: 'bank', payment_channel_name: 'Bank transfer', invoice_number: `INV-${n}`, invoice_date: '2026-11-01',
    request_id: null, request_number: null, urgent: false, fast_track: false, tax_open: false, open_amount: n * 1000, currency: 'IDR', hold: null, ...over,
  };
}

const NO = { edit: false, send: false, recall: false, decide: false, pay: false, remove_line: false };
export function detail(status: PaymentListStatus, lines: PaymentListLine[], over: Partial<PaymentListDetail> = {}, list: Partial<PaymentListDetail['list']> = {}): PaymentListDetail {
  return {
    list: {
      id: 'list-1', org_id: 'org-1', title: '12 Nov', planned_date: '2026-11-12', status, created_by: 'fin', created_at: '2026-11-09T03:00:00Z', updated_at: '2026-11-09T03:00:00Z',
      sender_id: null, sent_at: null, decider_id: null, decided_at: null, created_by_name: 'Tono Wijaya', decider_name: null, decider_role: null, sender_name: null, ...list,
    } as PaymentListDetail['list'],
    lines, totals: { currencies: [], projects: [], channels: [] }, events: [], decider_choices: [], paused: false,
    may: { ...NO, ...(status === 'draft' || status === 'recalled' ? { edit: true, send: true, remove_line: true } : status === 'sent' ? { decide: true } : { pay: true, remove_line: status === 'ready' }) }, ...over,
  };
}

export const indexRow = (over: Partial<PaymentListIndexRow> = {}): PaymentListIndexRow => ({
  id: 'list-1', title: '12 Nov', planned_date: '2026-11-12', status: 'draft', created_at: '2026-11-09T03:00:00Z', sent_at: null, decided_at: null,
  line_count: 12, paid_count: 0, totals: [{ currency: 'IDR', amount: 546740000 }], created_by_name: 'Tono Wijaya', decider_name: null, decider_role: null, sender_name: 'Tono Wijaya', ...over,
});

const MUTATIONS = ['create', 'addFromPurchases', 'addItems', 'remove', 'move', 'setDate', 'setPlannedDate', 'send', 'recall', 'decide', 'markRestPay', 'recordPayment'] as const;
export type MutationName = (typeof MUTATIONS)[number];
/** The list mutations as spies. A test sets what one of them answers. */
export function mutationSpies() {
  return Object.fromEntries(MUTATIONS.map((name) => [name, { mutateAsync: vi.fn(async (_input?: unknown): Promise<unknown> => ({})), isPending: false }])) as Record<MutationName, { mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }>;
}
/** A read of one list that the page asks again at the moment of a write: it answers this list. */
export const rereads = (answer: () => PaymentListDetail | undefined) => vi.fn(async (_options?: unknown) => ({ data: answer() }));
/** One page of an infinite read that has answered. */
export const pages = <T,>(rows: T[], over: object = {}) => ({ data: { pages: [{ rows, next_cursor: null, paused: false }] }, isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false, fetchNextPage: vi.fn(), isFetchingNextPage: false, ...over });
/** The database's own refusal, as the client throws it. */
export const refusal = (code: string, details?: object) => Object.assign(new Error(`${code}: the server's own sentence`), { code: '23514', details: details ? JSON.stringify(details) : undefined });
/** The reply never came. */
export const noReply = () => new TypeError('Failed to fetch');

/** The alert with words in it. The page also holds an empty live region for the short messages. */
export const shownAlert = () => waitFor(() => {
  const alert = screen.getAllByRole('alert').find((element) => element.textContent);
  if (!alert) throw new Error('no alert with words');
  return alert;
});
