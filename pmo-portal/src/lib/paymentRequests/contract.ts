/**
 * The contract of payment requests: the row types, the refusal codes, the function names, the answers of every database function and the three
 * repository interfaces. The stub migrations 3231, 3239, 3249, 3257, 3262 and 3267 state who may call each function and what it refuses.
 * `contract.test.ts` compares this file with those migrations, so a name that differs fails.
 *
 * An input is a `type`, because it is sent as jsonb. A money amount is a number with two decimals in the currency beside it. A date is
 * YYYY-MM-DD. A moment is an ISO timestamp.
 */
import type { Enums, Tables } from '@/src/lib/supabase/database.types';

// ── constants ───────────────────────────────────────────────────────────────────────────────────────────────

/** The largest file of a request. The bucket `payment-request-files` has the same limit. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const PAYMENT_REQUEST_FILES_BUCKET = 'payment-request-files';
/** One page of a list function. The server accepts 1 to 1000. */
export const PAYMENT_LIST_PAGE_SIZE = 200;
/** The most rows that one import call accepts. */
export const IMPORT_CHUNK_ROWS = 500;
/** The form of `payment_request_settings` for an organisation that has no row yet. The column defaults of 3230 are the same. */
export const DEFAULT_NUMBER_WIDTH = 4;
export const DEFAULT_NEXT_NUMBER = 1;
/** The longest texts that the tables accept. */
export const TEXT_LIMITS = { description: 200, newSupplierName: 200, invoiceNumber: 100, comment: 1000, numberPrefix: 20, documentName: 120, documentNote: 200, reference: 60, listTitle: 120 } as const;

export const DOC_KINDS = ['goods', 'service', 'rental'] as const;
export type PaymentRequestDocKind = (typeof DOC_KINDS)[number];
export const REQUEST_STATUSES = ['draft', 'waiting', 'returned', 'approved', 'rejected', 'cancelled', 'imported'] as const;
export type PaymentRequestStatus = (typeof REQUEST_STATUSES)[number];
export const REQUEST_HANDLINGS = ['normal', 'urgent', 'fast_track'] as const;
export type PaymentRequestHandling = (typeof REQUEST_HANDLINGS)[number];
export const REQUEST_STEPS = ['project', 'documents', 'tax', 'finance', 'fast_track'] as const;
export type PaymentRequestStep = (typeof REQUEST_STEPS)[number];
/** The steps whose people an Admin names. */
export const NAMED_STEPS = ['documents', 'tax', 'finance'] as const;
export type PaymentRequestNamedStep = (typeof NAMED_STEPS)[number];
export const STEP_STATUSES = ['waiting', 'done', 'skipped', 'returned', 'cancelled', 'not_used'] as const;
export type PaymentRequestStepStatus = (typeof STEP_STATUSES)[number];
export const READER_REASONS = ['requester', 'holder', 'decider', 'project_manager'] as const;
export type PaymentRequestReaderReason = (typeof READER_REASONS)[number];
export const WITHHELD_TAX_TYPES = ['pph23', 'pph4_2'] as const;
export type WithheldTaxType = (typeof WITHHELD_TAX_TYPES)[number];
export const LIST_STATUSES = ['draft', 'sent', 'ready', 'done', 'recalled'] as const;
export type PaymentListStatus = (typeof LIST_STATUSES)[number];
export const LIST_SOURCE_KINDS = ['bill', 'claim'] as const;
export type PaymentListSourceKind = (typeof LIST_SOURCE_KINDS)[number];
export const LIST_DECISIONS = ['pay', 'not_now'] as const;
export type PaymentListDecision = (typeof LIST_DECISIONS)[number];
export const REFERENCE_ENTITIES = ['request', 'bill', 'payment'] as const;
export type AccountingReferenceEntity = (typeof REFERENCE_ENTITIES)[number];
export type TaxTreatment = 'inclusive' | 'exclusive';
export type BudgetCategory = Enums<'budget_category'>;

/** `payment_request_events.kind`. The functions and the ERP dispatch write these kinds and no other, and the history has one text for each. */
export const REQUEST_EVENT_KINDS = [
  'created', 'sent', 'sent_again', 'file_added', 'file_replaced', 'file_unlinked', 'match_lines_recorded', 'step_approved', 'step_returned',
  'step_skipped', 'approved', 'bill_created', 'bill_linked', 'rejected', 'cancelled', 'holders_changed', 'taken_over', 'order_linked',
  'route_changed', 'tax_chosen', 'direct_bill_recorded', 'paid', 'imported', 'bill_sent', 'bill_sent_again',
] as const;
export type PaymentRequestEventKind = (typeof REQUEST_EVENT_KINDS)[number];
/** `payment_list_events.kind`. */
export const LIST_EVENT_KINDS = [
  'created', 'line_added', 'line_removed', 'line_moved', 'line_dated', 'date_set', 'rest_moved', 'sent', 'recalled', 'line_decided', 'rest_marked_pay',
  'decided', 'line_paid', 'done',
] as const;
export type PaymentListEventKind = (typeof LIST_EVENT_KINDS)[number];

/** Every refusal code of the epic. The text of each is `refusals:<CODE>` in English and Indonesian. */
export const REFUSAL_CODES = [
  'PR_NOT_BUILT', 'PR_OFF', 'PR_ERP_OWNED', 'PR_NOT_READY', 'PR_NUMBER_USED', 'PR_FAST_ERP', 'PR_FAST_OFF', 'PR_SKIP_NEEDS_CHECKS',
  'PR_BAD_STATE', 'PR_CHANGED', 'PR_INCOMPLETE', 'PR_MISSING_DOCUMENT', 'PR_DUPLICATE_INVOICE', 'PR_ABOVE_APPROVED', 'PR_GATE',
  'PR_PURCHASE_UNKNOWN', 'PR_SUBCONTRACT_CAPTURE', 'PR_NEEDS_SUPPLIER', 'PR_REASON_REQUIRED', 'PR_COMMENT_REQUIRED', 'PR_CURRENCY',
  'PR_NO_APPROVER', 'PR_ERP_ONE_BILL', 'PR_ERP_NO_ACCOUNT', 'PR_FILE_PATH', 'PR_FILE_SIZE', 'PR_SELF', 'PR_NOT_HOLDER', 'PR_SECOND_PERSON', 'PR_MATCH_OFF',
  'PR_MATCH_LINE', 'PR_CANNOT_HOLD', 'PR_REQUESTER_ACTIVE', 'PR_ORDER_MISMATCH', 'PR_ORDER_NOT_APPROVED', 'PR_TAX_TYPE', 'PR_TAX_NOT_CHOSEN',
  'PR_PAYER_REQUESTER', 'PR_PAYER_APPROVER', 'PR_BILL_PENDING', 'PR_BILL_MISMATCH', 'PR_BILL_LINKED', 'PR_ERP_TAX_SETUP',
  'PR_LIST_STATE', 'PR_LIST_EMPTY', 'PR_LIST_DECIDER',
  'PR_LIST_NOT_DECIDED', 'PR_LIST_NOT_PAY', 'PR_LIST_CHANGED', 'PR_BILL_OVER_OPEN',
] as const;
export type PaymentRequestRefusalCode = (typeof REFUSAL_CODES)[number];
/** The gate that `PR_GATE: <gate>` names. The text of each is `paymentRequests:gate.<gate>`. */
export const PURCHASE_GATES = ['purchase_closed', 'awaiting_approval', 'gate_approval_before_order', 'gate_request_before_order', 'gate_receipt_before_invoice', 'gate_approval_before_payment'] as const;
export type PaymentRequestPurchaseGate = (typeof PURCHASE_GATES)[number];

/** The functions a signed-in person may call, by the repository method that calls each. */
export const CLIENT_FUNCTIONS = {
  paymentRequests: {
    saveSettings: 'set_payment_request_settings', readSettings: 'payment_request_settings_read',
    saveRequiredDocument: 'payment_required_document_save', archiveRequiredDocument: 'payment_required_document_archive',
    list: 'payment_requests_list', get: 'payment_request_detail', context: 'payment_request_context',
    saveDraft: 'payment_request_save_draft', attach: 'payment_request_attach', detach: 'payment_request_detach_from_document',
    send: 'payment_request_send', cancel: 'payment_request_cancel',
    decide: 'payment_request_decide', recordMatchLines: 'payment_request_record_match_lines',
    saveStepPeople: 'payment_request_step_people_save', refreshHolders: 'payment_request_refresh_holders',
    takeOver: 'payment_request_take_over', linkOrder: 'payment_request_link_order', moveRoute: 'payment_request_move_route',
    setFirstPaymentTax: 'payment_request_set_first_payment_tax', fastTrackBills: 'payment_request_fast_track_bills',
    billFiles: 'payment_request_bill_files', erpBillFacts: 'payment_request_erp_bill_facts',
    importPreview: 'payment_request_import_preview', importSave: 'payment_request_import_save', importResult: 'payment_request_import_result',
  },
  paymentLists: {
    create: 'payment_list_create', addFromPurchases: 'payment_list_add_from_purchases', addItems: 'payment_list_add_items',
    remove: 'payment_list_remove', move: 'payment_list_move', setDate: 'payment_list_set_date', setPlannedDate: 'payment_list_set_planned_date', send: 'payment_list_send',
    recall: 'payment_list_recall', decide: 'payment_list_decide', markRestPay: 'payment_list_mark_rest_pay',
    recordPayment: 'payment_list_record_payment', candidates: 'payment_list_candidates', list: 'payment_list_index', get: 'payment_list_detail',
  },
  accountingReferences: {
    set: 'accounting_reference_set', importPreview: 'accounting_reference_import_preview', importSave: 'accounting_reference_import_save',
    exportRows: 'payment_export_rows', krCounts: 'payment_request_kr_counts',
  },
} as const;
/** The functions only the service role may call: the ERP dispatch and the operator. */
export const SERVICE_FUNCTIONS = {
  payerRefusal: 'payment_request_payer_refusal', erpBillRefusal: 'payment_request_erp_bill_refusal', linkErpBill: 'payment_request_link_erp_bill', setErpReady: 'operator_set_payment_request_erp_ready',
} as const;

// ── rows ────────────────────────────────────────────────────────────────────────────────────────────────────

/** A generated row whose text columns have the values of their check constraint. */
type Narrow<Row, Values> = Omit<Row, keyof Values> & Values;
export type PaymentRequestRow = Narrow<Tables<'payment_requests'>, {
  status: PaymentRequestStatus; origin: 'native' | 'imported'; doc_kind: PaymentRequestDocKind | null; tax_treatment: TaxTreatment | null;
  handling: PaymentRequestHandling; bill_state: 'to_push' | 'done' | null; imported_status: 'paid' | 'rejected' | 'cancelled' | 'open' | null;
  imported_people: ImportedPeople | null;
}>;
export type PaymentRequestStepRow = Narrow<Tables<'payment_request_steps'>, { step: PaymentRequestStep; status: PaymentRequestStepStatus; tax_type: WithheldTaxType | null }>;
export type PaymentRequestDocumentRow = Tables<'payment_request_documents'>;
export type PaymentRequestFileRow = Tables<'payment_request_files'>;
export type PaymentRequestEventRow = Narrow<Tables<'payment_request_events'>, { kind: PaymentRequestEventKind; data: Record<string, unknown> }>;
export type PaymentRequestMatchLineRow = Tables<'payment_request_match_lines'>;
export type PaymentRequiredDocumentRow = Narrow<Tables<'payment_required_documents'>, { kind: PaymentRequestDocKind }>;
export type PaymentListRow = Narrow<Tables<'payment_lists'>, { status: PaymentListStatus }>;
export type PaymentListLineRow = Narrow<Tables<'payment_list_lines'>, { source_kind: PaymentListSourceKind; decision: PaymentListDecision | null }>;
export type PaymentListEventRow = Narrow<Tables<'payment_list_events'>, { kind: PaymentListEventKind; data: Record<string, unknown> }>;
export type AccountingReferenceRow = Narrow<Tables<'accounting_references'>, { entity_type: AccountingReferenceEntity }>;
export interface ImportedPeople { approver_names: string[]; decided_on: string | null; paid_on: string | null }
export interface PersonName { id: string; name: string }

// ── settings ────────────────────────────────────────────────────────────────────────────────────────────────

export interface PaymentRequestSettings {
  enabled: boolean;
  /** The release row: false means that the switch is refused with PR_NOT_READY. */
  ready: boolean;
  erp_owned: boolean;
  /** Every ERP kind that owns purchases is released. True when none owns them. */
  erp_ready: boolean;
  number_prefix: string;
  number_width: number;
  next_number: number;
  /** The highest counter value in use, or null. `next_number` must be above it. */
  number_used: number | null;
  skip_project_approval: boolean;
  documents_check_on: boolean;
  tax_check_on: boolean;
  fast_track_enabled: boolean;
  required_documents: Pick<PaymentRequiredDocumentRow, 'id' | 'kind' | 'name' | 'min_amount' | 'note' | 'tax_document' | 'sort'>[];
  /** An empty list means the default: every active Finance member. */
  step_people: Record<PaymentRequestNamedStep, PersonName[]>;
}
/** A key that is missing keeps its stored value. */
export interface PaymentRequestSettingsInput {
  enabled?: boolean; numberPrefix?: string; numberWidth?: number; nextNumber?: number; skipProjectApproval?: boolean;
  documentsCheckOn?: boolean; taxCheckOn?: boolean; fastTrackEnabled?: boolean;
}
export interface RequiredDocumentInput { id?: string; kind: PaymentRequestDocKind; name: string; minAmount?: number | null; note?: string; taxDocument?: boolean; sort?: number }
export interface StepPeopleAnswer { step: PaymentRequestNamedStep; user_ids: string[]; stuck_request_ids: string[] }

// ── requests ────────────────────────────────────────────────────────────────────────────────────────────────

/** The facts a requester writes. A key that is missing keeps its value. A key that is null clears it. */
export type PaymentRequestFields = {
  project_id?: string | null; procurement_id?: string | null; supplier_id?: string | null; new_supplier_name?: string | null;
  doc_kind?: PaymentRequestDocKind | null; invoice_number?: string | null; no_number_kind?: string | null; invoice_date?: string | null;
  amount?: number | null; tax_treatment?: TaxTreatment | null; tax_amount?: number | null; currency?: string | null;
  budget_category?: BudgetCategory | null; payment_channel_id?: string | null; description?: string | null; wanted_payment_date?: string | null;
  handling?: PaymentRequestHandling; handling_reason?: string | null;
};
export type RequiredDocumentOfRequest = Pick<PaymentRequestDocumentRow, 'id' | 'required_document_id' | 'name' | 'note' | 'tax_document' | 'sort'>;
export interface SaveDraftAnswer { id: string; status: PaymentRequestStatus; updated_at: string; documents: RequiredDocumentOfRequest[] }
export interface SendRequestAnswer { id: string; number: string; status: PaymentRequestStatus; round: number; procurement_id: string }
export interface CancelRequestAnswer { id: string; status: 'cancelled'; purchase: 'cancelled' | 'kept' | 'none' }
export interface AttachFileInput { requestId: string; path: string; name: string; size: number; mime: string; documentIds?: readonly string[]; replacesFileId?: string | null }
/** A file the person chose. The repository uploads it, then records it with `attach`. */
export interface UploadFileInput { orgId: string; requestId: string; file: File; documentIds?: readonly string[]; replacesFileId?: string | null }

export const REQUEST_LIST_GROUPS = ['all', 'mine', 'waiting_for_me', 'returned', 'done'] as const;
export type PaymentRequestListGroup = (typeof REQUEST_LIST_GROUPS)[number];
/** `done` holds approved, rejected, cancelled and imported. A key that is missing filters nothing. */
export type PaymentRequestListFilter = {
  group?: PaymentRequestListGroup; search?: string; project_id?: string; supplier_id?: string; requester_id?: string; handling?: PaymentRequestHandling; status?: PaymentRequestStatus;
};
/** The last row of a page. `rank` is the priority that it had there. */
export type PaymentRequestListCursor = { rank: number; at: string; id: string };
export interface WaitingStepOfRequest { step: PaymentRequestStep; opened_at: string; holders: PersonName[] }
/** How much of the bill of a request is paid. */
export type PaymentStateOfRequest = 'unpaid' | 'part_paid' | 'paid';
export interface PaymentRequestListRow {
  id: string; number: string | null; status: PaymentRequestStatus; origin: 'native' | 'imported'; handling: PaymentRequestHandling;
  description: string | null; doc_kind: PaymentRequestDocKind | null; invoice_number: string | null;
  supplier_id: string | null; supplier_name: string | null; project_id: string | null; project_name: string | null; procurement_id: string | null;
  requester_id: string | null; requester_name: string | null;
  /** What the supplier asks for, the tax included. Null without an amount, or when the caller may not see prices. */
  total: number | null; currency: string | null;
  sent_at: string | null; created_at: string; wanted_payment_date: string | null;
  /** The open steps with their people. Empty when no step is open. */
  waiting: WaitingStepOfRequest[];
  /** No person may take an open step. */
  stuck: boolean;
  /** Null while the request has no bill. */
  payment_state: PaymentStateOfRequest | null;
}
export interface PaymentRequestListPage {
  rows: PaymentRequestListRow[]; counts: Record<PaymentRequestListGroup, number>;
  /** A connected system owns purchases and its kind is not released: nobody sends or decides. */
  paused: boolean; next_cursor: PaymentRequestListCursor | null;
}

export interface PaymentRequestPurchaseFacts {
  id: string; code: string | null; title: string; status: Enums<'procurement_status'>; project_id: string | null; project_name: string | null;
  supplier_id: string | null; supplier_name: string | null; currency: string; payment_channel_id: string | null; budget_category: BudgetCategory | null;
  /** Null when the caller may not see prices. */
  approved_total: number | null; billed_total: number | null;
}
export interface PaymentRequestContext {
  purchase: PaymentRequestPurchaseFacts | null;
  required_documents: Pick<PaymentRequiredDocumentRow, 'id' | 'kind' | 'name' | 'min_amount' | 'note' | 'tax_document' | 'sort'>[];
  /** Null when the organisation has payment channels off: the form then has no channel field. */
  channels: PersonName[] | null;
  fast_track_enabled: boolean; subcontract_capture_required: boolean; default_currency: string; paused: boolean;
}

export interface SimilarBill { kind: 'request' | 'bill'; id: string; procurement_id: string | null; number: string | null; supplier_name: string | null; invoice_number: string | null; invoice_date: string | null; amount: number | null; currency: string | null }
export interface OrderComparison { approved_total: number | null; billed_total: number; received_value: number; this_request: number; currency: string }
/** `message` is for a reader of the commands to that system. The totals are after the withheld tax, and null without the price right. */
export interface BillPush { state: 'waiting' | 'not_created' | 'amount_differs'; message: string | null; request_total: number | null; bill_total: number | null }
export interface TaxChoice { withheld_type: WithheldTaxType | null; withheld_amount: number | null; at: string; by_id: string | null; by_name: string | null }
/** Why a person who holds the fast track step cannot approve now. */
export const FAST_TRACK_BLOCKS = ['paused', 'own_request', 'not_eligible', 'erp_owned', 'purchase_closed', 'purchase_waiting', 'needs_purchase_approver'] as const;
export type FastTrackBlock = (typeof FAST_TRACK_BLOCKS)[number];
/** One change of an accounting reference. `new_reference` is null when the reference was removed. */
export interface AccountingReferenceChange { id: string; entity_type: AccountingReferenceEntity; old_reference: string | null; new_reference: string | null; actor_name: string | null; at: string }
/** The stored references of a request, its live invoice and the payments of that invoice, with every change of them, oldest first. */
export interface RequestReferences { request: string | null; bill: string | null; payments: { payment_id: string; reference: string | null }[]; events: AccountingReferenceChange[] }
/** A stored reference of an invoice or a payment of a purchase, as the purchase itself gives it. */
export interface PurchaseAccountingReference { entity_type: 'bill' | 'payment'; entity_id: string; reference: string }
export interface PaymentRequestDetail {
  request: PaymentRequestRow & { requester_name: string | null; project_name: string | null; supplier_name: string | null; supplier_has_tax_number: boolean | null; /** Null when the caller may not read it, or when none is recorded. */ supplier_tax_number: string | null; payment_channel_name: string | null; procurement_code: string | null; procurement_title: string | null };
  /** `seen` names the values that a waiting step decides on. Only a person who may decide the step gets it. The decision sends it back. */
  steps: (PaymentRequestStepRow & { decided_by_name: string | null; seen: string | null })[];
  /** `file_ids` are the live links only. */
  documents: (PaymentRequestDocumentRow & { file_ids: string[] })[];
  /** Every file, the replaced ones too. */
  files: (PaymentRequestFileRow & { uploaded_by_name: string | null })[];
  events: (PaymentRequestEventRow & { actor_name: string | null })[];
  /** The people who hold an open step. */
  holders: WaitingStepOfRequest[];
  match_lines: PaymentRequestMatchLineRow[];
  /** What was received of each item of the purchase, 0 included. For the person who enters the match lines. Empty for everyone else. */
  received_items: { item_id: string; quantity: number }[];
  /** For a person who holds a check. Empty for everyone else. */
  similar_bills: SimilarBill[];
  /** Null when the caller may not see prices, or when the request has no order. */
  order_comparison: OrderComparison | null;
  /** The bill of an approved request in a connected system. Null while none is expected. */
  bill_push: BillPush | null;
  /** Who chose the withheld tax and when: the tax check, or the payer of a fast track bill. Null while it is not chosen. */
  tax_choice: TaxChoice | null;
  /** The project approval waits, the rule that skips it is on, and the order has no received value. */
  received_value_missing: boolean;
  paid_amount: number; paused: boolean; stuck: boolean;
  references: RequestReferences;
  /** What the caller may do now. The server decides again at the write. */
  may: PaymentRequestMay;
}
export interface PaymentRequestMay {
  edit: boolean; send: boolean; cancel: boolean;
  /** The open step that the caller holds, or null. */
  decide_step_id: string | null;
  /** Null when nothing is in the way, and for a person who does not hold the fast track step. */
  fast_track_blocked: FastTrackBlock | null;
  record_match_lines: boolean; take_over: boolean; link_order: boolean; move_route: boolean; set_first_payment_tax: boolean; set_reference: boolean;
}

// ── steps ───────────────────────────────────────────────────────────────────────────────────────────────────

/** `taxType` and `taxAmount` belong to the tax step only. */
/** `seen` is the text of the step on the page. Another text now refuses the decision with PR_CHANGED. */
export interface DecideStepInput { stepId: string; decision: 'approve' | 'return'; seen: string; comment?: string | null; taxType?: WithheldTaxType | null; taxAmount?: number | null }
export interface DecideStepAnswer { request_id: string; status: PaymentRequestStatus; bill_id: string | null; bill_state: 'to_push' | 'done' | null; opened_steps: PaymentRequestStep[] }
export type MatchLineInput = { item_id: string; quantity: number; rate: number };
export interface RefreshHoldersAnswer { updated: number; stuck_request_ids: string[] }
export interface LinkOrderAnswer { request_id: string; procurement_id: string; previous_purchase: 'cancelled' | 'kept' }
export interface MoveRouteAnswer { request_id: string; handling: PaymentRequestHandling; opened_steps: PaymentRequestStep[] }
export interface FastTrackBill { invoice_id: string; procurement_id: string; request_id: string; number: string; tax_confirmed: boolean; estimated_withheld: number | null; estimated_withheld_type: WithheldTaxType | null }
export interface RequestBillFile { invoice_id: string; request_id: string; number: string; file_id: string; path: string; name: string; size: number; mime: string; uploaded_at: string }
export interface PaymentRequestErpBillFacts {
  request_id: string; procurement_id: string; amount: number; tax_treatment: TaxTreatment; tax_amount: number; withheld_type: WithheldTaxType | null;
  withheld_amount: number; invoice_number: string | null; invoice_date: string | null; currency: string; description: string;
  /** The account of the one line of a request without an order. Null when the bill takes the item of an order. */
  expense_account: string | null;
}

// ── payment lists ───────────────────────────────────────────────────────────────────────────────────────────

export type PaymentListItemInput = { source_kind: PaymentListSourceKind; source_id: string };
export type PaymentListSkipReason = 'on_other_list' | 'nothing_open' | 'not_live';
export interface AddFromPurchasesAnswer { added: number; purchases: number; skipped: { invoice_id: string; procurement_id: string; title: string; number: string | null; reason: PaymentListSkipReason; list_title: string | null }[] }
export interface AddItemsAnswer { added: number; skipped: { source_kind: PaymentListSourceKind; source_id: string; title: string; number: string | null; reason: PaymentListSkipReason; list_title: string | null }[] }
export interface ListStatusAnswer { list_id: string; status: PaymentListStatus }
export interface DecideLineAnswer { line_id: string; list_id: string; status: PaymentListStatus; undecided: number }
export interface MarkRestPayAnswer extends ListStatusAnswer { marked: number }
/** `openAmount` is the open amount of the line that the person saw. When it changed since, the payment is refused with `PR_LIST_CHANGED`. */
export interface RecordListPaymentInput { lineId: string; date: string; reference: string; amount: number; openAmount: number }
/** `payment_id` is null for a claim. */
export interface RecordListPaymentAnswer { payment_id: string | null; line_open_amount: number; list_status: PaymentListStatus }
/** `held`: this bill does not agree with its order. `sibling_held`: another bill of the same purchase is held. Both may be added, not paid. */
export type PaymentHold = 'held' | 'sibling_held' | null;
/** The facts of one bill or claim, as a list and the picker show them. `open_amount` is what the payee still receives after withheld tax. */
export interface PayableFacts {
  source_kind: PaymentListSourceKind; source_id: string; title: string; payee_name: string | null; procurement_id: string | null; procurement_code: string | null;
  project_id: string | null; project_name: string | null; payment_channel_id: string | null; payment_channel_name: string | null;
  invoice_number: string | null; invoice_date: string | null; request_id: string | null; request_number: string | null;
  open_amount: number; currency: string; hold: PaymentHold;
  /** `tax_open`: the bill came by the fast track and nobody confirmed its withheld tax, so the amount is an estimate. */
  urgent: boolean; fast_track: boolean; tax_open: boolean;
}
/** `postponed_by` is the title of the last list that marked it Not now. */
export interface PaymentListCandidate extends PayableFacts { postponed_by: string | null; on_list_title: string | null }
export type PaymentListCandidateCursor = { invoice_date: string | null; id: string };
export interface PaymentListCandidatePage { rows: PaymentListCandidate[]; next_cursor: PaymentListCandidateCursor | null }
export interface CurrencyTotal { currency: string; amount: number }
export interface PaymentListIndexRow extends Pick<PaymentListRow, 'id' | 'title' | 'planned_date' | 'status' | 'created_at' | 'sent_at' | 'decided_at'> {
  line_count: number; paid_count: number; totals: CurrencyTotal[]; created_by_name: string | null; decider_name: string | null; sender_name: string | null;
  /** The job role of the decider: a built-in role, or the access level of a person without one. */
  decider_role: string | null;
}
export type PaymentListCursor = { created_at: string; id: string };
export interface PaymentListIndexPage { rows: PaymentListIndexRow[]; paused: boolean; next_cursor: PaymentListCursor | null }
export interface PaymentListLine extends PayableFacts, Pick<PaymentListLineRow, 'id' | 'position' | 'planned_date' | 'decision' | 'comment' | 'active' | 'paid_at' | 'reference'> {
  paid_amount: number;
  /** The caller may record this payment now. The refusal code when not. */
  pay_refusal: PaymentRequestRefusalCode | null;
}
export interface PaymentListTotals {
  currencies: (CurrencyTotal & { paid: number })[];
  projects: (CurrencyTotal & { project_id: string | null; project_name: string | null })[];
  /** Null when the organisation has payment channels off. */
  channels: (CurrencyTotal & { payment_channel_id: string | null; payment_channel_name: string | null })[] | null;
}
export interface PaymentListDetail {
  list: PaymentListRow & { created_by_name: string | null; decider_name: string | null; decider_role: string | null; sender_name: string | null };
  lines: PaymentListLine[]; totals: PaymentListTotals; events: (PaymentListEventRow & { actor_name: string | null })[];
  /** The people who may decide this list: an Executive or Admin who did not send it and requested none of its payments. */
  decider_choices: PersonName[]; paused: boolean;
  may: { edit: boolean; send: boolean; recall: boolean; decide: boolean; pay: boolean; /** Finance, on a draft and on a decided list. */ remove_line: boolean };
}

// ── references, export and counts ───────────────────────────────────────────────────────────────────────────

/** `n` is the row number in the file. A missing entity means `request`. */
export type AccountingReferenceImportRow = { n: number; request_number: string | null; accounting_reference: string | null; entity?: string | null };
export const REFERENCE_IMPORT_REASONS = ['number_unknown', 'reference_blank', 'reference_too_long', 'entity_unknown', 'repeated_in_file'] as const;
export type AccountingReferenceImportReason = (typeof REFERENCE_IMPORT_REASONS)[number];
export interface AccountingReferenceImportOutcome { n: number; case: 'new' | 'changed' | 'unchanged' | 'refused'; reason: AccountingReferenceImportReason | null }
export interface PaymentExportRow {
  route: 'request' | 'direct' | 'imported'; entity: AccountingReferenceEntity; id: string; number: string | null; date: string | null; project_name: string | null;
  supplier_name: string | null; procurement_code: string | null; request_number: string | null; invoice_number: string | null; description: string | null;
  /** The live files of the record itself. */
  supplier_tax_number: string | null; budget_category: PaymentRequestRow['budget_category']; file_names: string[];
  amount: number | null; tax_amount: number | null; withheld_amount: number | null; currency: string | null; status: string; requester_name: string | null;
  recorded_by_name: string | null; payment_channel_name: string | null; accounting_reference: string | null;
}
export type PaymentExportCursor = { date: string; entity: AccountingReferenceEntity; id: string };
export interface PaymentExportPage { rows: PaymentExportRow[]; next_cursor: PaymentExportCursor | null }
export interface PaymentRequestCounts {
  month: string; from_request: number; direct: number; paid_without_document: number;
  direct_payments: { payment_id: string; procurement_id: string; recorded_by: string | null; job_role: string | null; paid_on: string; amount: number; currency: string }[];
}

// ── history import ──────────────────────────────────────────────────────────────────────────────────────────

/** One earlier request as text, as the file has it. The server reads the dates and the amounts. */
export type PaymentHistoryImportRow = {
  n: number; source_row_id: string | null; request_number: string | null; status: string | null; requested_on: string | null; decided_on?: string | null;
  paid_on?: string | null; requester_name: string | null; approver_names?: string[]; project_code?: string | null; supplier_name: string | null;
  invoice_number?: string | null; invoice_date?: string | null; amount: string | null; currency: string | null; tax_amount?: string | null;
  description: string | null; document_links?: string[];
};
export const HISTORY_IMPORT_REASONS = [
  'duplicate_in_file', 'number_taken', 'status_unknown', 'date_unreadable', 'project_unknown', 'amount_invalid', 'currency_invalid', 'required_blank', 'text_too_long', 'already_entered',
] as const;
export type PaymentHistoryImportReason = (typeof HISTORY_IMPORT_REASONS)[number];
export interface PaymentHistoryImportOutcome { n: number; case: 'new' | 'unchanged' | 'refused' | 'left_out'; reason: PaymentHistoryImportReason | null; warning: 'number_ahead_of_counter' | null }
export interface PaymentHistorySaveInput { rows: readonly PaymentHistoryImportRow[]; batchId?: string | null; allowedHosts?: readonly string[] }
export interface PaymentHistorySaveAnswer { batch_id: string; rows: PaymentHistoryImportOutcome[] }
export interface PaymentHistoryImportResult {
  /** Null, with no rows, when the last import is asked for and the organisation has none. */
  batch_id: string | null; created_at: string | null; created_by_name: string | null;
  rows: { n: number; source_row_id: string | null; outcome: 'loaded' | 'unchanged' | 'refused' | 'left_out'; reason: PaymentHistoryImportReason | null; request_id: string | null }[];
  links: { request_id: string; number: string; url: string; reason: 'host_not_allowed' | 'timeout' | 'status' | 'private_address' }[];
  totals: { project_code: string | null; currency: string; source_amount: number; stored_amount: number }[];
}

// ── repositories ────────────────────────────────────────────────────────────────────────────────────────────

export interface PaymentRequestRepository {
  saveSettings(input: PaymentRequestSettingsInput): Promise<PaymentRequestSettings>;
  readSettings(): Promise<PaymentRequestSettings>;
  /** Answers the id. */
  saveRequiredDocument(input: RequiredDocumentInput): Promise<string>;
  archiveRequiredDocument(id: string): Promise<void>;
  list(filter?: PaymentRequestListFilter, cursor?: PaymentRequestListCursor | null, limit?: number): Promise<PaymentRequestListPage>;
  get(id: string): Promise<PaymentRequestDetail>;
  context(input: { procurementId?: string | null; projectId?: string | null; docKind?: PaymentRequestDocKind | null; amount?: number | null }): Promise<PaymentRequestContext>;
  /** `clientRequestId` makes a retry of the first save return the same draft. */
  saveDraft(fields: PaymentRequestFields, ids?: { requestId?: string | null; clientRequestId?: string | null }): Promise<SaveDraftAnswer>;
  /** Answers the id of the file. */
  attach(input: AttachFileInput): Promise<string>;
  /** Uploads the file, then records it. Answers the id of the file. */
  upload(input: UploadFileInput): Promise<string>;
  /** A short-lived link to open one file. */
  fileUrl(path: string): Promise<string>;
  detach(documentId: string, fileId: string): Promise<void>;
  send(id: string): Promise<SendRequestAnswer>;
  cancel(id: string, reason?: string | null): Promise<CancelRequestAnswer>;
  decide(input: DecideStepInput): Promise<DecideStepAnswer>;
  /** Returns the `seen` of the step with these lines, for the decision that follows. */
  recordMatchLines(requestId: string, lines: readonly MatchLineInput[], seen: string): Promise<string>;
  saveStepPeople(step: PaymentRequestNamedStep, userIds: readonly string[], expectedUserIds?: readonly string[] | null): Promise<StepPeopleAnswer>;
  refreshHolders(): Promise<RefreshHoldersAnswer>;
  takeOver(id: string): Promise<void>;
  linkOrder(id: string, procurementId: string): Promise<LinkOrderAnswer>;
  moveRoute(id: string, handling: PaymentRequestHandling, reason: string): Promise<MoveRouteAnswer>;
  /** Allowed while payment requests are off, so that a fast track bill can still be paid. */
  setFirstPaymentTax(invoiceId: string, withheldType: WithheldTaxType | null, withheldAmount: number): Promise<void>;
  fastTrackBills(): Promise<FastTrackBill[]>;
  billFiles(procurementId: string): Promise<RequestBillFile[]>;
  erpBillFacts(id: string): Promise<PaymentRequestErpBillFacts>;
  importPreview(rows: readonly PaymentHistoryImportRow[]): Promise<PaymentHistoryImportOutcome[]>;
  importSave(input: PaymentHistorySaveInput): Promise<PaymentHistorySaveAnswer>;
  /** Null asks for the last import of the organisation. */
  importResult(batchId: string | null): Promise<PaymentHistoryImportResult>;
}
export interface PaymentListRepository {
  /** Answers the id. */
  create(title: string, plannedDate?: string | null): Promise<string>;
  addFromPurchases(listId: string, purchaseIds: readonly string[]): Promise<AddFromPurchasesAnswer>;
  addItems(listId: string, items: readonly PaymentListItemInput[]): Promise<AddItemsAnswer>;
  /** A decided list asks for a comment. */
  remove(lineId: string, comment?: string | null): Promise<void>;
  /** The first line has position 1. */
  move(lineId: string, position: number): Promise<void>;
  setDate(lineId: string, plannedDate: string | null): Promise<void>;
  /** The planned date of the whole list. A line with a date of its own keeps it. */
  setPlannedDate(listId: string, plannedDate: string | null): Promise<void>;
  send(listId: string, deciderId: string): Promise<ListStatusAnswer>;
  recall(listId: string): Promise<ListStatusAnswer>;
  decide(lineId: string, decision: PaymentListDecision, comment?: string | null): Promise<DecideLineAnswer>;
  markRestPay(listId: string): Promise<MarkRestPayAnswer>;
  recordPayment(input: RecordListPaymentInput): Promise<RecordListPaymentAnswer>;
  candidates(listId: string, search?: string | null, cursor?: PaymentListCandidateCursor | null): Promise<PaymentListCandidatePage>;
  list(cursor?: PaymentListCursor | null, limit?: number): Promise<PaymentListIndexPage>;
  get(id: string): Promise<PaymentListDetail>;
}
export interface AccountingReferenceRepository {
  /** A blank reference removes the stored one. */
  set(entity: AccountingReferenceEntity, entityId: string, reference: string): Promise<void>;
  importPreview(rows: readonly AccountingReferenceImportRow[]): Promise<AccountingReferenceImportOutcome[]>;
  importSave(rows: readonly AccountingReferenceImportRow[]): Promise<AccountingReferenceImportOutcome[]>;
  exportRows(from: string, to: string, cursor?: PaymentExportCursor | null): Promise<PaymentExportPage>;
  /** The month that holds this date. */
  krCounts(month: string): Promise<PaymentRequestCounts>;
}
