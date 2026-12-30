/**
 * Classifies a mutation/transition error into a human toast headline by its preserved
 * Postgres/PostgREST code. Promoted from `pages/ProcurementDetails.tsx` to a shared lib
 * (ADR-0017) so every CRUD mutation can surface a classified, recoverable failure instead of
 * a generic one.
 *
 * AC-ERR-002 (2026-07-28 Discover pass): `detail` is PRODUCT COPY, not a debug channel. It
 * used to be the verbatim backend message, which put text like
 * `new row violates row-level security policy for table "companies"` on the product surface —
 * internal table names and RLS mechanics, shown to an end user who can do nothing with them.
 * The families Postgres writes ITSELF (42501/23505/23503) are now mapped to human sentences;
 * the families WE write (P0001 `RAISE EXCEPTION`, REQUEST_TIMEOUT, `AppError`, `overrides`)
 * are already human copy and pass through unchanged — replacing those with a generic sentence
 * would destroy the only specific information the user has. The verbatim text is always
 * returned as `rawDetail` and logged to the console in DEV: diagnostics, never UI.
 *
 * Code mapping:
 *   P0001 → illegal state/stage transition (RAISE EXCEPTION in a state-machine RPC)
 *   42501 → insufficient privilege / SoD (RLS or RPC role check)
 *   23505 → unique-constraint violation (duplicate)
 *   23503 → foreign-key violation (the row is still referenced — e.g. an in-use company delete)
 *   REQUEST_TIMEOUT → a `withTimeout`-wrapped mutation hit its deadline (UI-freeze hardening,
 *                      `withTimeout.ts`'s `REQUEST_TIMEOUT_CODE`) — recoverable, not a crash
 *   else  → generic "Update failed"
 *
 * The code is read structurally (any error exposing a string `.code` — `AppError`,
 * `ProcurementError`, `TimesheetWriteError`, or a raw PostgREST error), so the helper
 * is backend-agnostic.
 *
 * `overrides` (ops-admin-surface S4): an optional caller-specific code→headline map, checked
 * BEFORE the built-in Postgres-code mapping — so a call-site with its own non-Postgres codes
 * (e.g. the admin-invite-user edge fn's `DUPLICATE_EMAIL`/`INVITE_UNAUTHORIZED`/`INVALID_ROLE`/
 * `UNKNOWN_ORG`) can classify them without this shared helper needing to know every caller's
 * vocabulary. An unmatched code (in neither `overrides` nor the built-in map) falls through to
 * the generic "Update failed" headline, same as today.
 *
 * FR-PHG-010/011 (ADR-0067): this is also the single friction-instrumentation point. A
 * `save_failed` analytics event fires from here — not from `useEntityForm` — because this is
 * the one place where "the user was shown a mutation error" is reliably knowable: dozens of call
 * sites across `pages/`/`src/` versus 17 entity forms, none of which passed the hook the props its
 * (now-deleted) `save_failed` branch needed. See ADR-0067 for why the obvious fix ("just pass
 * the missing prop") would still have produced zero events.
 */
import i18next from 'i18next';
import { safeTrack } from './analytics/safeTrack';
import { parseRefusal, reasonInWords } from './refusals';
import { catalogueSentence } from './catalogueLookup';
import { trackSaveFailed, trackBulkImportFailed } from './analytics';

/**
 * This file's own copy in the active language (#3878), with the English as the fallback. The keys live in `ui`: every signed-in
 * route loads it (`SHARED_NAMESPACES`). Called at classification time, never at module load, so it follows a language switch.
 * `classifyMutationError.i18n.test.tsx` fails on a sentence that is written here without a key.
 */
const t = (key: string, english: string): string => (i18next.isInitialized ? i18next.t(key, { defaultValue: english }) : english);

const updateFailed = () => t('ui:mutationError.updateFailed', 'Update failed');
/** True for the headline of an error the classifier has no better words for, in the active language. */
export const isGenericHeadline = (headline: string): boolean => headline === updateFailed();

/** Stable, PII-free classification slugs for the friction event (ADR-0067). Exported so bulk-loop
 *  call sites can build a per-classification tally for `trackBatchSaveFailed` (2026-07-27
 *  code-quality review #2) — the same classification `classifyMutationError` already computes,
 *  now surfaced instead of re-derived. */
export type FrictionClass =
  | 'illegal_transition' | 'permission_denied' | 'duplicate'
  | 'in_use' | 'timeout' | 'override' | 'unclassified';

/**
 * Known module ids / operations (2026-07-27 review round 2 #3): SINGLE-SOURCED — each closed set
 * is declared ONCE as a `const` tuple; the exported TS union and the runtime `Set` both derive
 * from it. Previously the union and the `Set` were two independent hand-written lists of the same
 * 16/8 values — in sync today, but a future edit to one and not the other would drift SILENTLY (a
 * new value type-checks at the call site, then collapses to 'unknown'/'classify' in the payload,
 * with no error anywhere). Also (review #3): `module`/`operation` typed as plain `string`
 * type-checked `classifyMutationError(err, undefined, { module: company.name })` — the SAME shape
 * as the `capture_dead_clicks` leak, one authoring mistake away.
 */
const ANALYTICS_MODULES = [
  'administration', 'approvals', 'auth', 'budget-account-map', 'companies', 'contacts',
  'dashboard', 'incidents', 'meetings', 'my-tasks', 'procurement', 'projects', 'reports', 'sales',
  'settings', 'timesheets', 'unknown',
] as const;
export type AnalyticsModule = (typeof ANALYTICS_MODULES)[number];

/** `'import'` (2026-07-27 #2) marks a `trackBatchSaveFailed`/`trackBulkImportFailed` aggregate —
 *  never a per-row event. */
const CLASSIFY_OPERATIONS = [
  'create', 'update', 'delete', 'archive', 'approve', 'push', 'classify', 'import',
] as const;
export type ClassifyOperation = (typeof CLASSIFY_OPERATIONS)[number];

export interface ClassifyContext {
  /** Which module the user was in, e.g. 'companies'. Never derived from user input. */
  module?: AnalyticsModule;
  /** Defaults to 'classify' when omitted. */
  operation?: ClassifyOperation;
  /**
   * SECURITY (2026-07-27 review round 2 #2): set `true` inside a per-row/per-item LOOP (a bulk
   * import commit) to skip this call's OWN analytics capture. Looping classifyMutationError
   * per-row would multiply one user click into thousands of `save_failed` events — PostHog's
   * free-allowance overage DISCARDS PERMANENTLY, so a large bulk failure can silently exhaust
   * the month's headroom and flatten every OTHER chart into a false "nobody uses the product"
   * signal. The classification/headline/detail return value is unaffected — only the analytics
   * side effect is skipped. Tally `classification` per loop iteration and call
   * `trackBatchSaveFailed` ONCE after the loop instead.
   *
   * Also set it when a SECOND call site will classify the SAME error and fire the event — e.g. a
   * form modal classifying a rejection for its in-dialog error region (AC-ERR-001) while the page
   * classifies the same rejection for its toast. One user-visible failure, one `save_failed`.
   */
  suppressCapture?: boolean;
  /** Caller-owned product wording for known refusal details; never pass backend text through to the UI when a localized message exists. */
  detailOverrides?: Record<string, string>;
}

// RUNTIME guards (not just the types above): TS types are erased at runtime and a caller can
// always bypass them with `as AnalyticsModule` — the enforcement that actually stops a leak is
// this Set lookup, not the type annotation. The type exists for a good compile-time authoring
// experience; the Set (derived from the SAME array as the type, never re-listed) is what makes
// the leak unrepresentable.
const KNOWN_MODULES: ReadonlySet<string> = new Set(ANALYTICS_MODULES);
const KNOWN_OPERATIONS: ReadonlySet<string> = new Set(CLASSIFY_OPERATIONS);

function boundModule(module: AnalyticsModule | undefined): AnalyticsModule {
  return module && KNOWN_MODULES.has(module) ? module : 'unknown';
}

function boundOperation(operation: ClassifyOperation | undefined): ClassifyOperation {
  return operation && KNOWN_OPERATIONS.has(operation) ? operation : 'classify';
}

/**
 * SECURITY (2026-07-27 finding): `.code` is typed `string | undefined` (`AppError.code`,
 * `src/lib/appError.ts:16`) — unbounded by construction — and at least one real call site
 * (`src/lib/db/adminUsers.ts:103`, `new AppError(data.error, data.error)`) reads it straight
 * from an external/edge-fn response body, which can carry arbitrary text (an ERP error message
 * routinely embeds the offending record's name/value). A verbatim pass-through into the
 * `reason_code` analytics property would leak that text under an innocuous-looking key — the
 * same class of leak `capture_dead_clicks` was for autocapture, arriving through a different
 * door. `boundReasonCode` closes it: only a reviewed allowlist of known application codes, or a
 * shape that is structurally too short to hold free text (a genuine Postgres SQLSTATE, an HTTP
 * status, a PostgREST error code), ever leaves this function verbatim; everything else collapses
 * to the literal string `'other'`. Truncating instead of bounding was rejected — a truncated
 * customer name is still a customer name.
 *
 * Adding a new custom application error code? It will NOT flow through automatically — add it to
 * `KNOWN_REASON_CODES` (a deliberate friction point, not an oversight).
 */
const KNOWN_REASON_CODES = new Set([
  // Postgres/PostgREST codes already classified in classifyCode() below.
  'P0001', '42501', '23505', '23503', '23514', 'REQUEST_TIMEOUT',
  // Plan limits (migration 0535, plans lane S5): seats and active projects raise their own SQLSTATE
  // so the FE can localise exactly these two refusals without hijacking P0001's many other meanings.
  'PL001', 'PL002',
  // Custom application-level codes (AppError/InviteError), reviewed 2026-07-27.
  'BAD_REQUEST', 'DUPLICATE_EMAIL', 'INVITE_UNAUTHORIZED', 'INVALID_ROLE', 'UNKNOWN_ORG',
  'BINDING_NOT_FOUND', 'REF_NOT_FOUND', 'INTERNAL_ERROR',
  // #2252: the invite edge fn's neutral outcome for an address that cannot be added.
  'INVITE_NOT_ADDABLE',
  // #2252: the invite edge fn's retryable answer for the loser of a concurrent invite.
  'INVITE_RETRY',
  'activity-type-unconfigured', 'command-held', 'commit-rejected', 'config-rejected',
  'cross-org-link-rejected', 'employee-unlinked', 'erp-company-unset', 'external-owned', 'external-unreachable',
  'native-budget-not-adopted', 'native-timesheet-not-adopted', 'not-found',
  'procurement-inbound-adopt-no-case-link', 'project-unmapped', 'revenue-not-enabled',
  'snapshot-replaced-mid-read',
  // #784 (reviewed 2026-10-07): the PMO-native revenue repository refusals.
  'native-invoice-needs-project', 'native-receipt-needs-invoice', 'native-revenue-read-only', 'reference-too-long',
  'payment-in-flight-for-bill',
  // #1508: a stock command refused for a rule of the document (422) or for who is posting it (403).
  'stock-command-refused', 'stock-actor-refused',
  // #784 (reviewed 2026-10-07): migration 0275's refusal details, mapped to the code by `src/lib/db/revenueNative.ts`.
  'erp-owns-revenue', 'not-pmo-native', 'pmo-native',
  'payment-date-missing', 'payment-date-future', 'payment-date-before-invoice', 'receipt-amount-invalid',
  'withheld-amount-invalid', 'receipt-split-mismatch', 'withholding-slip-missing', 'receipt-on-pmo-invoice',
  'invoice-lines-count', 'invoice-line-invalid', 'invoice-total-invalid', 'vat-rate-missing',
  'invoice-not-receivable', 'invoice-has-receipts', 'down-payment-recovered', 'receipt-already-cancelled', 'illegal-transition',
  'sod-self-approval', 'sod-author-missing', 'native-drafts-open',
  // #1817 (reviewed 2026-11-06): migration 0704's refusal details; 0924 adds claim-kind.
  'claim-already-invoiced', 'no-client', 'claim-total-mismatch', 'claim-kind', 'claim-erp-raise-in-flight',
  // #1415 (migration 0731): payment-allocation refusals, mapped by `src/lib/db/revenueNative.ts`.
  'allocation-exceeds-unapplied', 'allocation-exceeds-balance', 'allocation-amount-invalid', 'allocation-duplicate-invoice',
  'allocation-client-mismatch', 'allocation-currency-mismatch', 'allocation-already-reversed', 'receipt-not-applicable',
  'request-id-reused',
  // #2624 (reviewed 2026-11-20): migration 1021's open-billing-stage refusal, mapped by `src/lib/db/revenueNative.ts`.
  'billing-stages-incomplete',
]);

/** A genuine Postgres SQLSTATE is exactly 5 alphanumeric characters — too short to hold a name. */
const SQLSTATE_SHAPE = /^[0-9A-Z]{5}$/;
/** An HTTP status code — 3 digits, 1xx-5xx. */
const HTTP_STATUS_SHAPE = /^[1-5][0-9]{2}$/;
/** PostgREST's own short error codes, e.g. `PGRST116`. */
const POSTGREST_SHAPE = /^PGRST[0-9]{2,4}$/;

function boundReasonCode(code: string | undefined): string {
  if (!code) return 'unknown';
  if (KNOWN_REASON_CODES.has(code)) return code;
  if (SQLSTATE_SHAPE.test(code) || HTTP_STATUS_SHAPE.test(code) || POSTGREST_SHAPE.test(code)) {
    return code;
  }
  return 'other';
}

/**
 * AC-ERR-002: the human replacement for a message Postgres wrote about its own internals.
 * Only the constraint families whose text is MACHINE-generated are listed — see the module
 * docstring for why app-authored messages are deliberately absent.
 */
/** The four org purchase rules (0360 `procurement_gate_message`). The app's words are in `NAMED_DETAIL`. */
const PURCHASE_RULE_DETAILS: ReadonlySet<string> = new Set([
  'gate_request_before_order', 'gate_approval_before_order', 'gate_receipt_before_invoice', 'gate_approval_before_payment',
  // #1935 (migration 0699): moving a purchase that has attached journal lines; the message names who can detach.
  'purchase-move-has-journal-lines',
]);

/**
 * #2745: the app's own sentence for a refusal the database names in its details (or, for a stale save, by SQLSTATE 40001), so
 * the English text of the database is not the second line. A refusal the database does not name still passes its text through.
 */
const NAMED_DETAIL: Record<string, () => string> = {
  gate_request_before_order: () => t('ui:mutationError.gateRequest', 'Your organization requires a purchase request before an order.'),
  gate_approval_before_order: () => t('ui:mutationError.gateApprovalOrder', 'Your organization requires an approval before an order.'),
  gate_receipt_before_invoice: () => t('ui:mutationError.gateReceipt', 'Your organization requires a goods receipt before a supplier invoice.'),
  gate_approval_before_payment: () => t('ui:mutationError.gateApprovalPayment', 'Your organization requires an approval before payment.'),
  'purchase-move-has-journal-lines': () => t('ui:mutationError.purchaseHasJournalLines', 'A purchase with attached journal lines cannot move to another project. Ask Finance or an Admin to detach the lines first.'),
  'closeout-incomplete': () => t('ui:mutationError.closeoutIncomplete', 'This work order cannot close yet. Complete its required close-out items first.'),
  'billing-officer-steps-only': () => t('ui:mutationError.billingOfficerSteps', 'The Billing Officer role runs billing steps only. Ask Finance to do this.'),
  'receipt-amount-invalid': () => t('ui:mutationError.receiptAmount', 'Enter an amount above zero, with no more than 2 decimals.'),
  'withheld-amount-invalid': () => t('ui:mutationError.withheldAmount', 'Enter zero or more, with no more than 2 decimals.'),
  'invoice-line-invalid': () => t('ui:mutationError.invoiceLine', 'Each line needs an item code or a description of up to 140 characters, a quantity above zero with no more than 3 decimals, and a rate of zero or more with no more than 2 decimals.'),
  'invoice-not-receivable': () => t('ui:mutationError.invoiceNotReceivable', 'Only an approved invoice that is not fully paid can take a payment.'),
  'vat-rate-missing': () => t('ui:mutationError.vatRateMissing', 'Record the VAT rate with the contract value of the project, then create the invoice.'),
  'not-pmo-native': () => t('ui:mutationError.notPmoNative', 'Do this in the ERP instead.'),
  'native-drafts-open': () => t('ui:mutationError.nativeDraftsOpen', 'Approve or cancel them before the ERP takes over customer invoices.'),
  '40001': () => t('ui:mutationError.staleDetail', 'This changed since you opened it, so nothing was saved. Reload and try again.'),
};
const namedDetail = (key: string | undefined): string | undefined =>
  key !== undefined && Object.prototype.hasOwnProperty.call(NAMED_DETAIL, key) ? NAMED_DETAIL[key]() : undefined;

const POSTGRES_GENERATED_DETAIL: Record<string, () => string> = {
  '23514': () => t('ui:mutationError.conflict', 'This change conflicts with the current document state. Refresh and try again.'),
  '42501': () => t('ui:mutationError.noPermissionDetail', 'Your role does not allow this change. Ask an administrator if you think it should.'),
  '23505': () => t('ui:mutationError.duplicateDetail', 'Another record already uses one of these values. Change it and try again.'),
  '23503': () => t('ui:mutationError.inUseDetail', 'Another record still refers to this one. Remove or reassign those references first, or archive it instead.'),
};

/**
 * ⛔ `42501` IS THE ONE CODE BOTH SIDES WRITE, and treating it as machine-generated defeats our own
 * rule (see the module docstring: "the families WE write are already human copy and pass through
 * unchanged"). Postgres raises 42501 for `permission denied for table …` and RLS refusals; the app
 * ALSO raises it, deliberately, for every segregation-of-duties refusal — each carrying a
 * hand-written remedy naming what to do next.
 *
 * WHAT BROKE (#577, from the #566 security review). A PM who set the value on their own draft work
 * order clicks Issue and reads "Your role does not allow this change. Ask an administrator." Their
 * ROLE is fine — the second pair of eyes is missing. And they are pointed at the one role that can
 * dissolve the control by raising the ceiling or changing their role. The actual remedy — *get your
 * supervisor to set the value* — is written by the server, in the error, and never reaches the
 * screen. That does not leak anything; it defeats the control's usability, which for an SoD control
 * is most of the point.
 *
 * ⚑ WHY THE TEST IS INVERTED rather than marking app-authored messages. The obvious fix — give the
 * SoD refusals their own errcode — was measured and rejected: 140 assertions across 16 pgTAP files
 * pin `42501` on exactly those RPCs, and they encode real security behaviour, so the change would
 * churn the tests that prove the control while proving nothing itself. Postgres's own 42501 texts
 * are instead a small, closed, stable set, so they are matched HERE and everything else — which in
 * this codebase means every `RAISE EXCEPTION` we wrote — passes through as the human copy it is.
 *
 * ⚑ THE FAILURE MODE IF THIS SET IS INCOMPLETE is a technical sentence on screen, never a leak of
 * data: these strings carry a table or relation name, which the raw-detail channel already showed
 * users before AC-ERR-002. Weighed against silently swallowing the only actionable sentence a user
 * gets on a blocked money action, an occasional ugly string is the better failure.
 */
const POSTGRES_AUTHORED_42501 = [
  /^permission denied for /i,
  /^permission denied to /i,
  /^must be owner of /i,
  /violates row-level security policy/i,
];

/** Exported for data-access layers whose backend writes a Postgres-authored refusal without a
 *  usable code (e.g. a Supabase Storage upload), so they can pin the code the classifier maps. */
export function isPostgresAuthored42501(message: string): boolean {
  return POSTGRES_AUTHORED_42501.some((re) => re.test(message));
}

/**
 * The 0206 trigger's inbound-/action guard (#526 security review): a 42501 whose message is
 * exactly this string means the caller tried to link a task to a meeting they cannot read —
 * injecting an action item into someone else's minute. Belt-and-braces only: the ActionItemModal
 * opens solely from a meeting the user is already reading, so this essentially never fires from
 * the real UI. It exists so a hand-crafted request (or a future caller) gets a legible message
 * instead of the generic "your role does not allow this" 42501 copy, which would misdescribe it.
 */
const MEETING_READ_DENIED_MARKER = 'task meeting must be one you can read';
export function isMeetingReadDenied(err: unknown): boolean {
  const code = (err as { code?: unknown })?.code;
  const message = err instanceof Error ? err.message : '';
  return code === '42501' && message.includes(MEETING_READ_DENIED_MARKER);
}

/**
 * #2531 (migration 0991): the 23514 refusals the task triggers author themselves, in plain product copy. Matched on
 * the message (the code alone is shared with every CHECK) so they surface instead of the generic detail.
 */
const TASK_RULE_MESSAGES = [
  'proof of completion is required before this task can be Done',
  'proof of a completed task cannot be removed; reopen the task first',
  'a task holds at most 10 proof attachments',
  'task is linked to a work order of its current project; clear the work order before moving it',
  'a task without a project cannot name a work order',
  'work order must belong to the task\'s own project',
  'a cancelled work order takes no new tasks',
  // #2587 (migration 1070): the record-link guard's own wording.
  'this record is already finished',
  'the record belongs to a different project than the task',
];
const isTaskRule = (code: string | undefined, message: string): boolean =>
  code === '23514' && TASK_RULE_MESSAGES.includes(message);
/**
 * The sentence for a database refusal (`FAMILY_CODE: text`): the `refusals` catalogue entry when that catalogue is loaded
 * in the active language, else the database's own text without its code. The first call asks for the catalogue, so a
 * refusal that arrives before it loads still never shows the code, and the next one reads in the person's language.
 */
function refusalDetail(err: unknown): string | undefined {
  const r = parseRefusal(err);
  if (!r) return undefined;
  if (!i18next.isInitialized) return r.text;
  const lng = i18next.language;
  if (!i18next.hasResourceBundle(lng, 'refusals')) {
    void i18next.loadNamespaces('refusals');
    return r.text;
  }
  const translate = i18next.t.bind(i18next);
  const values = reasonInWords(r.values, translate);
  const lookup = (key: string) => catalogueSentence(translate, key, values);
  const figures = Object.keys(r.values).length ? lookup(`refusals:${r.code}_figures`) : '';
  return figures || lookup(`refusals:${r.code}`) || r.text;
}

/**
 * #3799/#3797: the two sentences for a save that changed nothing (`SAV_NOT_SAVED`) or hit a record that changed after it was
 * opened (`SAV_CHANGED`). The `refusals` entry is the headline and `<CODE>_detail` the second line, in the person's language;
 * until the catalogue loads, the English fallback shows.
 */
function saveRefusalLines(err: unknown): { headline: string; detail: string } | undefined {
  const r = parseRefusal(err);
  if (r?.family !== 'SAV') return undefined;
  const headline = r.code === 'SAV_CHANGED' ? t('ui:mutationError.recordChanged', 'This record changed since you opened it. Nothing was saved.') : t('ui:mutationError.notSaved', 'Nothing was saved.');
  if (!i18next.isInitialized) return { headline, detail: '' };
  const lng = i18next.language;
  if (!i18next.hasResourceBundle(lng, 'refusals')) {
    void i18next.loadNamespaces('refusals');
    return { headline, detail: '' };
  }
  const lookup = (key: string) => catalogueSentence(i18next.t.bind(i18next), key);
  return { headline: lookup(`refusals:${r.code}`) || headline, detail: lookup(`refusals:${r.code}_detail`) };
}

/**
 * #2587 (migration 1070): a second open task for the same record. The pre-insert guard raises 23505 with this message
 * (naming the existing task in `details`); the partial unique indexes are the concurrency backstop and raise a bare
 * 23505. Both read the same to the user, who is told to open the task that exists.
 */
const OPEN_TASK_FOR_RECORD = /an open task already exists for this record|tasks_(procurement|expense_claim|material_request)_open_uniq/;
const taskRuleHeadline = () => t('ui:mutationError.taskRule', 'A task rule applies');
/** Named row CHECKs: two links at once, a link on a task that requires proof (FR-RLT-019), reversed task and work order dates (#3484, #3485). */
const ROW_CHECKS: Record<string, () => { headline: string; detail: string }> = {
  tasks_end_on_or_after_start: () => ({ headline: taskRuleHeadline(), detail: t('ui:mutationError.taskDates', 'A due date must be on or after the start date.') }),
  work_orders_end_on_or_after_start: () => ({ headline: t('ui:mutationError.workOrderRule', 'A work order rule applies'), detail: t('ui:mutationError.workOrderDates', 'An end date must be on or after the start date.') }),
  tasks_one_record_link: () => ({ headline: taskRuleHeadline(), detail: t('ui:mutationError.taskOneRecord', 'A task can follow one record at a time.') }),
  tasks_record_link_no_proof: () => ({ headline: taskRuleHeadline(), detail: t('ui:mutationError.taskProofRecord', 'A task that requires proof of completion cannot follow a record.') }),
};
const rowCheckOf = (code: string | undefined, message: string) =>
  code === '23514' ? Object.entries(ROW_CHECKS).find(([name]) => message.includes(name))?.[1]() : undefined;

export interface ClassifiedMutationError {
  /** The primary, human headline. */
  headline: string;
  /** USER-FACING secondary line — safe product copy (AC-ERR-002). */
  detail: string;
  /** The verbatim backend message. Diagnostics only — never render it to an end user. */
  rawDetail: string;
  classification: FrictionClass;
}

/**
 * No reply reached the app, so whether the server saved is unknown. The shapes the Supabase client and the browser
 * throw: a `fetch` TypeError (`Failed to fetch`, Safari `Load failed`, Firefox `NetworkError when attempting to fetch
 * resource`, Node `fetch failed`), PostgREST's error object for one (`message: 'TypeError: Failed to fetch'`, `code: ''`),
 * a `FunctionsFetchError` (`Failed to send a request to the Edge Function`), and `invokeWithTimeout`'s synthetic one
 * (`code: 'external-unreachable'`). An error that carries any other code came back from the server: a refusal.
 */
const NO_REPLY_MESSAGE = /^(TypeError:\s*)?(Failed to fetch|fetch failed|Load failed|NetworkError when attempting to fetch resource)|^Failed to send a request to the Edge Function/i;
export function isNoReplyError(err: unknown): boolean {
  const e = err as { name?: unknown; code?: unknown; message?: unknown } | null | undefined;
  if (!e || typeof e !== 'object') return false;
  const code = typeof e.code === 'string' ? e.code : '';
  if (code === 'external-unreachable') return true;
  if (code !== '') return false;
  return e.name === 'FunctionsFetchError' || (typeof e.message === 'string' && NO_REPLY_MESSAGE.test(e.message));
}

export function classifyMutationError(
  err: unknown,
  overrides?: Record<string, string>,
  context?: ClassifyContext,
): ClassifiedMutationError {
  const noReply = isNoReplyError(err);
  // A lost reply is a timeout for the person: the same class and headline. The raw text ("Failed to fetch") is not product copy.
  const rawDetail = noReply ? t('ui:mutationError.noReply', 'The connection dropped before the server replied.') : err instanceof Error ? err.message : t('ui:mutationError.unknown', 'An error occurred');
  const code = noReply
    ? 'REQUEST_TIMEOUT'
    : typeof (err as { code?: unknown })?.code === 'string'
      ? (err as { code: string }).code
      : undefined;
  // ⚑ 42501 is decided by the MESSAGE, not by the code alone — see POSTGRES_AUTHORED_42501. Every
  // other code in the map is written only by Postgres, so the code is enough for those.
  const generated =
    code === '42501'
      ? isPostgresAuthored42501(rawDetail ?? '')
        ? POSTGRES_GENERATED_DETAIL['42501']()
        : undefined
      : code
        ? POSTGRES_GENERATED_DETAIL[code]?.()
        : undefined;
  const detailOverride = code && context?.detailOverrides && Object.prototype.hasOwnProperty.call(context.detailOverrides, code)
    ? context.detailOverrides[code]
    : undefined;
  const databaseDetails = typeof (err as { details?: unknown } | null)?.details === 'string'
    ? (err as { details: string }).details
    : undefined;
  const isPurchaseRule = code === '23514' && databaseDetails !== undefined && PURCHASE_RULE_DETAILS.has(databaseDetails);
  const safeCheckDetail = code === '23514'
    ? databaseDetails === 'm365-source-collision'
      ? t('ui:mutationError.sourceCollision', 'This entry already has a file or link; refresh and clear it before relinking.')
      : POSTGRES_GENERATED_DETAIL['23514']()
    : undefined;
  // A data helper that moves the name of the refusal into the code has a headline for it, which already states the rule.
  const headlineSaysIt = code !== undefined && code === databaseDetails && Boolean(overrides && Object.prototype.hasOwnProperty.call(overrides, code));
  const taskRule = isTaskRule(code, rawDetail);
  const openTaskForRecord = code === '23505' && OPEN_TASK_FOR_RECORD.test(rawDetail);
  const rowCheck = rowCheckOf(code, rawDetail);
  const refusal = refusalDetail(err);
  const detail = detailOverride
    ?? (openTaskForRecord ? t('ui:mutationError.openTaskDetail', 'This record already has an open task. Open it instead of creating another.') : undefined)
    ?? rowCheck?.detail
    ?? refusal
    ?? namedDetail(databaseDetails) ?? namedDetail(code)
    ?? (headlineSaysIt ? '' : undefined)
    ?? (taskRule ? rawDetail : undefined) ?? safeCheckDetail ?? generated ?? rawDetail;

  if (import.meta.env.DEV) {
    // The dev-only affordance for the raw text (AC-ERR-002): table/constraint names and RLS
    // mechanics are for whoever is debugging, and the console is where they look.
    console.debug('[mutation-error]', code ?? '(no code)', rawDetail);
  }

  // FR-PHG-010/011 (ADR-0067): this is the single point where "the user was shown a mutation
  // error" is knowable. Instrumenting here instead of in the 17 entity forms means a new form
  // cannot forget to opt in, and errors that never touch a form (import, export, ERP push) are
  // covered too. safeTrack because this runs INSIDE error handling — an analytics fault must
  // never propagate into the path that is already recovering. Only the stable code + slug
  // leave; never `detail` (which may embed a user-entered value, e.g. a duplicate-key message).
  const classification = classifyCode(code, overrides);
  // SECURITY (review round 2 #2): `suppressCapture` skips ONLY this side effect — a bulk-import
  // loop calls this per row for its headline/detail but must not multiply one click into
  // thousands of events; see ClassifyContext.suppressCapture + trackBatchSaveFailed below.
  if (!context?.suppressCapture) {
    safeTrack(() =>
      trackSaveFailed(classification, boundOperation(context?.operation), boundReasonCode(code), boundModule(context?.module)),
    );
  }

  if (code && overrides && Object.prototype.hasOwnProperty.call(overrides, code)) {
    return { headline: overrides[code], detail, rawDetail, classification };
  }

  if (rowCheck) return { headline: rowCheck.headline, detail, rawDetail, classification };
  if (taskRule) return { headline: taskRuleHeadline(), detail, rawDetail, classification };

  // #3194: the task-template functions name the line or the existing group after a stable prefix; show that part.
  const templateRule = /^TTPL_(TEMPLATE|APPLIED|RECORD):\s*(.+)$/s.exec(rawDetail);
  if (templateRule) {
    const headline = templateRule[1] === 'APPLIED' ? t('ui:mutationError.templateApplied', 'Already created from this template')
      : templateRule[1] === 'RECORD' ? t('ui:mutationError.templateRecord', "This template can't be used on that record") : t('ui:mutationError.templateFix', 'The template needs a fix');
    return { headline, detail: templateRule[2], rawDetail, classification };
  }

  const saveRefusal = saveRefusalLines(err);
  if (saveRefusal) return { ...saveRefusal, rawDetail, classification };

  if (openTaskForRecord) return { headline: t('ui:mutationError.openTask', 'A task is already open'), detail, rawDetail, classification };

  if (isPurchaseRule) return { headline: t('ui:mutationError.purchaseRule', 'A purchase rule applies'), detail, rawDetail, classification };

  // 22023 is also raised by other app paths with their own copy; only the rejection rule is mapped here.
  if (code === '22023' && /rejection comment required/i.test(rawDetail)) {
    return { headline: t('ui:mutationError.rejectionComment', 'Add a rejection comment'), detail: t('ui:mutationError.rejectionCommentDetail', 'Tell the requester why this purchase is rejected, then try again.'), rawDetail, classification };
  }

  // #1607: 0749 refuses a PMO-only order on an ERP-owned purchase; a permission headline would misdescribe it.
  if (code === '42501' && rawDetail.includes('Record the purchase order to place the order there')) {
    return { headline: t('ui:mutationError.recordPurchaseOrder', 'Record the purchase order instead'), detail, rawDetail, classification };
  }

  switch (code) {
    case 'P0001':
      return { headline: t('ui:mutationError.moveNotAllowed', "That move isn't allowed from the current stage."), detail, rawDetail, classification };
    case '42501':
      return { headline: t('ui:mutationError.noPermission', "You don't have permission to do that."), detail, rawDetail, classification };
    case '23505':
      return { headline: t('ui:mutationError.duplicate', 'That already exists.'), detail, rawDetail, classification };
    case '23503':
      return { headline: t('ui:mutationError.inUse', 'Still in use'), detail, rawDetail, classification };
    case 'REQUEST_TIMEOUT':
      return { headline: t('ui:mutationError.timedOut', "Request timed out — we couldn't confirm whether it saved."), detail, rawDetail, classification };
    default:
      return { headline: updateFailed(), detail, rawDetail, classification };
  }
}

function classifyCode(code: string | undefined, overrides?: Record<string, string>): FrictionClass {
  if (code && overrides && Object.prototype.hasOwnProperty.call(overrides, code)) return 'override';
  switch (code) {
    case 'P0001': return 'illegal_transition';
    case '42501': return 'permission_denied';
    case '23505': return 'duplicate';
    case '23503': return 'in_use';
    case 'REQUEST_TIMEOUT': return 'timeout';
    default: return 'unclassified';
  }
}

/**
 * Fires a bulk-import commit run's failures as a DISTINCT `bulk_import_failed` event, ONE PER
 * NON-ZERO CLASSIFICATION BUCKET (2026-07-27 code-quality review #2 — the fix that replaced a
 * single `save_failed` lump). Reusing `save_failed` with a lump `failed_count` was wrong on two
 * counts: `save_failed`'s "Save failures by reason" tile counts EVENTS, so a 5,000-row import
 * failure would contribute exactly 1 to whichever bucket it landed in — indistinguishable from a
 * single real failure — AND the per-row reason distribution would be discarded (RLS vs
 * duplicates becomes unanswerable). Aggregating per classification instead fires at most 7 events
 * per run (`FrictionClass` has 7 members) — quota-safe AND distribution-preserving. Call sites
 * that loop `classifyMutationError` per row/record pass `{ suppressCapture: true }` on every
 * per-item call, tally each returned `classification`, and call this ONCE after the loop. Buckets
 * with a zero (or absent) count are skipped; an entirely empty/zero tally is a no-op.
 */
export function trackBatchSaveFailed(
  module: AnalyticsModule | undefined,
  classificationCounts: Partial<Record<FrictionClass, number>>,
): void {
  const boundedModule = boundModule(module);
  for (const [classification, count] of Object.entries(classificationCounts)) {
    if (!count || count <= 0) continue;
    safeTrack(() => trackBulkImportFailed(boundedModule, classification, count));
  }
}

/**
 * A headline and its detail as one message: "<headline>. <detail>". Several headlines already end in a full stop, so a plain
 * template printed "That already exists.. Another record…"; the stop is added only when the headline does not carry one.
 */
export function joinSentences(headline: string, detail: string): string {
  const head = headline.trimEnd();
  return `${/[.!?…]$/.test(head) ? head : `${head}.`} ${detail}`;
}
