import type { PaymentRequestDetail, PaymentRequestMay, PaymentRequestStep } from '@/src/lib/paymentRequests/contract';

/** A request as `payment_request_detail` answers it, for the unit tests of the steps. */
type Step = PaymentRequestDetail['steps'][number];
export const step = (name: PaymentRequestStep, status: Step['status'], over: Partial<Step> = {}): Step => ({
  id: `s-${name}`, org_id: 'o', request_id: 'r1', round: 1, step: name, status, holder_ids: [], opened_at: '2026-11-03T02:00:00Z',
  decided_by: null, decided_by_name: null, decided_at: null, comment: null, facts_hash: null, tax_type: null, tax_amount: null,
  seen: status === 'waiting' ? `seen-${name}` : null, ...over,
});
const NO: PaymentRequestMay = {
  edit: false, send: false, cancel: false, decide_step_id: null, fast_track_blocked: null, record_match_lines: false, take_over: false, link_order: false, move_route: false,
  set_first_payment_tax: false, set_reference: false,
};
export const detailOf = (over: Partial<Omit<PaymentRequestDetail, 'request' | 'may'>> & { request?: Partial<PaymentRequestDetail['request']>; may?: Partial<PaymentRequestMay> } = {}): PaymentRequestDetail => ({
  steps: [], documents: [], files: [], events: [], holders: [], match_lines: [], received_items: [], similar_bills: [], order_comparison: null, bill_push: null, tax_choice: null, received_value_missing: false, paid_amount: 0, paused: false, stuck: false,
  references: { request: null, bill: null, payments: [], events: [] },
  ...over,
  request: {
    id: 'r1', org_id: 'o', number: 'R-1', status: 'waiting', origin: 'native', doc_kind: 'rental', description: 'Crane, October', requester_id: 'u-req', requester_name: 'Ada Requester',
    project_id: 'p1', project_name: 'East plant', supplier_id: 'v1', supplier_name: 'Crane Supplier', supplier_has_tax_number: true, supplier_tax_number: '01.234.567.8-901.000', new_supplier_name: null,
    procurement_id: 'pr1', procurement_code: 'C-1', procurement_title: 'Crane', purchase_made_by_request: false, invoice_number: 'INV-1', no_number_kind: null, invoice_date: '2026-10-31',
    amount: 1000, tax_treatment: 'exclusive', tax_amount: 110, currency: 'IDR', budget_category: null, payment_channel_id: null, payment_channel_name: null,
    wanted_payment_date: null, handling: 'normal', handling_reason: null, round: 1, sent_at: '2026-11-03T02:00:00Z', created_at: '2026-11-03T02:00:00Z', updated_at: '2026-11-03T02:00:00Z',
    bill_id: null, bill_state: null, client_request_id: null, fast_track_checker_id: null, finance_approver_id: null, tax_confirmed_at: null, import_batch_id: null, import_key: null,
    imported_at: null, imported_people: null, imported_requester_name: null, imported_status: null, imported_supplier_name: null, ...over.request,
  },
  may: { ...NO, ...over.may },
});
