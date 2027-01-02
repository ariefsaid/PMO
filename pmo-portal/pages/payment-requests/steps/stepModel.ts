import { formatCurrency, formatNumberExact } from '@/src/lib/format';
import { netOf } from '@/src/lib/vendorWithholding';
import type { PaymentRequestDetail, PaymentRequestFields, PaymentRequestStep } from '@/src/lib/paymentRequests/contract';

/** What the screens of the steps derive from one read of a request. The database decides who may act; `detail.may` says it. */
export type StepRow = PaymentRequestDetail['steps'][number];
export type StepKey = PaymentRequestStep | 'payment';
export type StepView = 'done' | 'waiting' | 'upcoming' | 'skipped' | 'returned' | 'cancelled' | 'rejected';
export interface RequestStep { key: StepKey; state: StepView; row: StepRow | null }

/** The newest row of each step: the highest round, then the latest opening. */
export function currentSteps(steps: readonly StepRow[]): Map<PaymentRequestStep, StepRow> {
  const latest = new Map<PaymentRequestStep, StepRow>();
  for (const row of steps) {
    const held = latest.get(row.step);
    if (!held || row.round > held.round || (row.round === held.round && row.opened_at > held.opened_at)) latest.set(row.step, row);
  }
  return latest;
}

/** A step with the text that its decision sends back. */
export type HeldStep = StepRow & { seen: string };
/** The step that this person may decide now, or null. */
export function heldStep(detail: PaymentRequestDetail): HeldStep | null {
  return detail.steps.find((row): row is HeldStep => row.id === detail.may.decide_step_id && row.seen !== null) ?? null;
}

export interface RequestMoney { net: number; tax: number; total: number }
/** The invoice before tax, its tax and its total. */
export function requestMoney(request: Pick<PaymentRequestDetail['request'], 'amount' | 'tax_treatment' | 'tax_amount'>): RequestMoney {
  const amount = request.amount ?? 0;
  const tax = request.tax_amount ?? 0;
  const net = netOf(amount, request.tax_treatment === 'inclusive' ? 'inclusive' : 'exclusive', tax);
  return { net, tax, total: request.tax_treatment === 'inclusive' ? amount : (Math.round(amount * 100) + Math.round(tax * 100)) / 100 };
}

/** The withheld tax that is decided: by the tax check, or by the payer of a fast track bill. Null while it is not decided. */
export function decidedTax(detail: PaymentRequestDetail): { type: StepRow['tax_type']; amount: number } | null {
  if (detail.request.handling === 'fast_track') {
    // A payer may correct the choice until the first payment. The events come in order, so the last one counts.
    const chosen = detail.events.filter((event) => event.kind === 'tax_chosen').at(-1);
    if (!chosen) return null;
    return { type: (chosen.data.withheld_type as StepRow['tax_type']) ?? null, amount: Number(chosen.data.withheld_amount ?? 0) };
  }
  const row = currentSteps(detail.steps).get('tax');
  return row?.status === 'done' ? { type: row.tax_type, amount: row.tax_amount ?? 0 } : null;
}

const closedBy = { cancelled: 'cancelled', rejected: 'rejected' } as const;

/** Every step of the request in order, the payment last. A check that is off is absent. */
export function stepsOfRequest(detail: PaymentRequestDetail): RequestStep[] {
  const { request } = detail;
  const rows = currentSteps(detail.steps);
  const closed = request.status === 'cancelled' || request.status === 'rejected' ? closedBy[request.status] : null;
  const keys: PaymentRequestStep[] = request.handling === 'fast_track' ? ['fast_track'] : ['project', 'documents', 'tax', 'finance'];
  const steps = keys.flatMap((key): RequestStep[] => {
    const row = rows.get(key) ?? null;
    if (row?.status === 'not_used' && (key === 'documents' || key === 'tax')) return [];
    if (row && (row.status === 'done' || row.status === 'skipped')) return [{ key, state: row.status, row }];
    if (closed) return [{ key, state: closed === 'rejected' && key === 'project' ? 'rejected' : 'cancelled', row }];
    if (row && (row.status === 'waiting' || row.status === 'returned')) return [{ key, state: row.status, row }];
    return [{ key, state: 'upcoming', row }];
  });
  const due = Math.round((requestMoney(request).total - (decidedTax(detail)?.amount ?? 0)) * 100);
  const payment: StepView = closed ? 'cancelled' : request.status !== 'approved' ? 'upcoming' : Math.round(detail.paid_amount * 100) >= due ? 'done' : 'waiting';
  return [...steps, { key: 'payment', state: payment, row: null }];
}

/** When the last decision of the request was taken: the payment waits since then. */
export function approvedAt(detail: PaymentRequestDetail): string | null {
  const rows = currentSteps(detail.steps);
  return rows.get(detail.request.handling === 'fast_track' ? 'fast_track' : 'finance')?.decided_at ?? null;
}

export interface ResendChanges {
  /** The fields that differ from the request as it was read. */
  fields: Partial<PaymentRequestFields>;
  /** The documents whose live files changed since the last send. */
  replacedDocuments: readonly { name: string; tax_document: boolean }[];
}
export type RepeatReason = { kind: 'document'; name: string } | { kind: 'facts' } | { kind: 'unfinished' } | { kind: 'kept' };
export interface ResendStep { step: PaymentRequestStep; repeats: boolean; reason: RepeatReason }

const FACTS: Record<'project' | 'documents' | 'tax', readonly (keyof PaymentRequestFields)[]> = {
  project: ['procurement_id', 'amount', 'currency', 'supplier_id', 'new_supplier_name', 'budget_category', 'tax_treatment', 'tax_amount'],
  documents: ['invoice_number', 'invoice_date', 'amount'],
  tax: ['amount', 'tax_treatment', 'tax_amount', 'supplier_id', 'new_supplier_name'],
};

/**
 * The steps that run again once the requester sends a returned request: a step that is not finished, and a finished step whose own
 * facts changed (`payment_request_step_facts` in the database). The repeating steps come first.
 */
export function stepsAfterResend(detail: PaymentRequestDetail, changes: ResendChanges): ResendStep[] {
  const handling = changes.fields.handling ?? detail.request.handling;
  const rows = currentSteps(detail.steps);
  if (handling === 'fast_track') return [{ step: 'fast_track', repeats: true, reason: { kind: 'unfinished' } }];
  const changed = (step: keyof typeof FACTS): RepeatReason | null => {
    const document = step === 'project' ? undefined : changes.replacedDocuments.find((d) => step === 'documents' || d.tax_document);
    if (document) return { kind: 'document', name: document.name };
    return FACTS[step].some((key) => key in changes.fields) ? { kind: 'facts' } : null;
  };
  const list: ResendStep[] = [];
  for (const step of ['project', 'documents', 'tax'] as const) {
    const row = rows.get(step);
    if (row?.status === 'not_used' && step !== 'project') continue;
    const why = changed(step);
    const finished = row?.status === 'done' || row?.status === 'skipped';
    list.push(finished && !why ? { step, repeats: false, reason: { kind: 'kept' } } : { step, repeats: true, reason: why ?? { kind: 'unfinished' } });
  }
  const finance = rows.get('finance');
  if (finance && finance.status !== 'not_used' && finance.status !== 'cancelled') list.push({ step: 'finance', repeats: true, reason: { kind: 'unfinished' } });
  return [...list.filter((s) => s.repeats), ...list.filter((s) => !s.repeats)];
}

/** An amount that a person decides on: the cents show when there are any. Without a currency it is the plain number. */
export const exactMoney = (value: number, currency: string | null): string => (currency ? formatCurrency(value, currency, { precision: Number.isInteger(value) ? 'whole' : 'minor' }) : formatNumberExact(value));

/** The settings card "Steps and people" (`StepSettingsSection`). */
export const STEP_SETTINGS_PATH = '/administration/accounting#payment-request-steps';
