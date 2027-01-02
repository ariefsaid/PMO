import type { TFunction } from 'i18next';
import type { StatusVariant } from '@/src/components/blocks/StatusPill';
import type { PaymentRequestListRow, PaymentRequestStatus, PaymentStateOfRequest, WaitingStepOfRequest } from '@/src/lib/paymentRequests/contract';

/** Where a request stands, in words and a tone. The list, the page and the purchase say it the same way. */
export interface RequestBadge { variant: StatusVariant; label: string }

/** The name of one open step, as the badge of a list row says it. */
export const stepBadge = (step: WaitingStepOfRequest['step'], t: TFunction): RequestBadge => ({ variant: 'warn', label: t(`paymentRequests:step.${step}`, step) });

/** The badge of a request. While the checks wait, it names Finance, because one or two checks can be open. */
export function requestBadge(r: { status: PaymentRequestStatus; waiting: readonly Pick<WaitingStepOfRequest, 'step'>[]; paymentState: PaymentStateOfRequest | null }, t: TFunction): RequestBadge {
  if (r.status === 'waiting') {
    const step = r.waiting[0]?.step;
    if (!step) return { variant: 'warn', label: t('paymentRequests:status.waiting', 'Waiting for approval') };
    return step === 'documents' || step === 'tax' ? { variant: 'warn', label: t('paymentRequests:state.checked', 'Checked by Finance') } : stepBadge(step, t);
  }
  if (r.status === 'approved') {
    return r.paymentState === 'paid' ? { variant: 'won', label: t('paymentRequests:paymentState.paid', 'Paid') }
      : r.paymentState === 'part_paid' ? { variant: 'neutral', label: t('paymentRequests:paymentState.part_paid', 'Partly paid') } : { variant: 'neutral', label: t('paymentRequests:state.waitingPayment', 'Waiting for payment') };
  }
  return { variant: r.status === 'rejected' ? 'lost' : 'neutral', label: t(`paymentRequests:status.${r.status}`, r.status) };
}

/**
 * The badge in the header of one request. The steps below it name the open step, so the badge says who acts. On a phone the person who
 * decides sees no steps, so the badge names the step there. Lists keep the name of the step (`requestBadge`).
 */
export function pageBadge(r: Parameters<typeof requestBadge>[0] & { paused: boolean; creatingInvoice: boolean; phoneStep: WaitingStepOfRequest['step'] | undefined }, t: TFunction): RequestBadge {
  if (r.status === 'waiting') {
    if (r.paused) return { variant: 'warn', label: t('paymentRequests:state.paused', 'Paused') };
    if (r.phoneStep) return r.phoneStep === 'fast_track' ? { variant: 'warn', label: t('paymentRequests:state.waitingYou', 'Waiting for you') } : stepBadge(r.phoneStep, t);
    const step = r.waiting[0]?.step;
    if (step === 'fast_track') return { variant: 'warn', label: t('paymentRequests:state.waitingCheck', 'Waiting for a check') };
    if (step === 'project' || step === 'finance') return { variant: 'warn', label: t('paymentRequests:status.waiting', 'Waiting for approval') };
  }
  if (r.status === 'approved' && r.creatingInvoice) return { variant: 'warn', label: t('paymentRequests:state.creatingInvoice', 'Creating the invoice') };
  return requestBadge(r, t);
}

export const LIST_GROUPS = ['for_me', 'for_others', 'returned', 'approved', 'draft', 'closed'] as const;
export type ListGroup = (typeof LIST_GROUPS)[number];

export function groupOfRequest(r: Pick<PaymentRequestListRow, 'status' | 'waiting'>, userId: string | undefined): ListGroup {
  switch (r.status) {
    case 'waiting': return r.waiting.some((w) => w.holders.some((h) => h.id === userId)) ? 'for_me' : 'for_others';
    case 'returned': return 'returned';
    case 'approved': case 'imported': return 'approved';
    case 'draft': return 'draft';
    default: return 'closed';
  }
}

const HANDLING_ORDER = { fast_track: 0, urgent: 1, normal: 2 } as const;
/** When the open step of a request began to wait. A request without an open step counts from its send. */
export const waitingSince = (r: Pick<PaymentRequestListRow, 'waiting' | 'sent_at' | 'created_at'>): string => r.waiting.map((w) => w.opened_at).sort()[0] ?? r.sent_at ?? r.created_at;

/** The groups in order, and in each group the fast track first, then urgent, then the longest wait. */
export function orderRequests<T extends PaymentRequestListRow>(rows: readonly T[], userId: string | undefined): T[] {
  return [...rows].sort((a, b) => LIST_GROUPS.indexOf(groupOfRequest(a, userId)) - LIST_GROUPS.indexOf(groupOfRequest(b, userId))
    || HANDLING_ORDER[a.handling] - HANDLING_ORDER[b.handling] || waitingSince(a).localeCompare(waitingSince(b)) || a.id.localeCompare(b.id));
}
