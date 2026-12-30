import { DateField, TextArea } from '@/src/components/blocks/fields';
import { TaxRateFields } from '@/src/components/blocks/TaxRateFields';
import { useStandaloneTaxFields } from '@/src/hooks/useStandaloneTaxFields';
/**
 * ProcurementDecisionZone — the DecisionCard region of the procurement detail
 * (refactor: procurement-detail-dedup). Lifted verbatim out of the
 * ProcurementDetails god-file to shrink it; behavior + rendered output unchanged.
 *
 * ░░ DECISION AREA — one responsive action set after review evidence (S-20) ░░
 * Identity, request value, line items and budget evidence precede this zone. The same
 * complete action set serves desktop and phone; there is no mirrored mobile CTA. Contains:
 *   • SoD hint (D6) — ONE muted inline line (condensed from a boxed GateNotice) so
 *     the viewer learns WHY they can/can't act without a heavy banner
 *   • Notes — PROGRESSIVE DISCLOSURE: a quiet "Add a note" link reveals the optional
 *     textarea inline (no always-on field); approve/reject only
 *   • O3 inline VI capture (replaces "Mark Vendor Invoiced" when clicked)
 *   • Action row: ONE primary → outline secondaries → destructive LAST (D7/D8)
 *   • GR/VI capture (D17) — quiet ghost links co-located below the primary CTA
 *   • Inline mutation error (role=alert)
 *
 * Non-sticky: the strip sits in normal flow (RecordActionZone sticky={false}); it
 * still renders THROUGH RecordActionZone so the `record-action-zone` enforcement
 * contract holds. The SoD/transition state machine (gating, pendingConfirm, RPC
 * calls, confirm dialog) is UNCHANGED — only layout + Notes disclosure changed.
 */
import React from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { groupRefIsPmoAuthored } from './groupRef';
import { useMoneyInputMask } from '@/src/components/blocks/fields';
import { MobileDecisionBar, type MobileDecisionAction } from '@/src/components/templates/MobileDecisionBar';
import { RecordActionZone } from '@/src/components/templates/RecordActionZone';
import { Card, CardPad } from '@/src/components/blocks/Card';
import { FieldError, FormGrid } from '@/src/components/blocks/form';
import { focusAfterRow, handleInlineRowKeys } from '@/src/components/blocks/form/inlineRow';
import { SelectField } from '@/src/components/blocks/fields';
import { Button } from '@/src/components/blocks/ActionButton';
import { Input } from '@/src/components/shadcn/input';
import { Icon } from '@/src/components/blocks/Icon';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { purchaseAttribution } from './purchaseAttribution';
import { BillHoldNotice } from './BillHoldNotice';
import { RecordCaptureForm, RecordCaptureTrigger, type StagedRecord } from './RecordCaptureForm';
import { VI_FIELD_TEST_IDS } from './vendorInvoiceTestIds';
import { RECORD_AMOUNT_ERROR, parseRecordAmount } from './recordAmount';
import {
  TAX_TREATMENT_OPTIONS,
  VI_TAX_REQUIRED_HINT,
  taxIsPmoAuthored,
  ERP_AUTHORED_TAX,
} from './vendorInvoiceTax';
import type {
  ProcurementStatus,
  ProcurementDetail,
  CaptureVendorInvoiceInput,
} from '@/src/lib/db/procurementLifecycle';
import type { useProcurementMutations } from '@/src/hooks/useProcurementDetail';
import { TaskPushBadge } from '@/src/components/tasks/TaskPushBadge';
import { IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import { useOrgTaxDefault, useTaxTreatmentPreselect } from '@/src/hooks/useOrgTaxDefault';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import { useVendorTaxDefault } from '@/src/hooks/useVendorTaxDefault';
import { useNativeVendorTax } from '@/src/hooks/useVendorBillTax';
import { NativeWithholdingField, TaxSuggestedFrom } from './VendorBillTaxFields';
import { itemsNetTotal } from '@/src/lib/vendorWithholding';
import { SubcontractBillLines } from './SubcontractBillLines';
import type { SubcontractBillLineInput } from '@/src/lib/db/subcontracts';
import { formatMoneyInputValue } from '@/src/lib/format';

/**
 * What the inline VI capture hands up to the page (#505). Derived from the DAL's
 * `CaptureVendorInvoiceInput` rather than restated, so a NEW required field on the RPC contract
 * breaks THIS FORM at compile time instead of at the RPC. `procurementId` comes from the route and
 * `notes` from the decision zone's own notes box, so both are the page's to supply.
 */
export type VendorInvoiceCapture = Omit<CaptureVendorInvoiceInput, 'procurementId' | 'notes'> & {
  /** Present for a subcontract purchase with issued BoQ lines (#1513 S7.4): routes to the capped capture RPC. */
  lines?: SubcontractBillLineInput[];
};

type ActionVariant = 'primary' | 'success' | 'destructive' | 'outline';

export interface DecisionAction {
  to: ProcurementStatus;
  label: string;
  variant: ActionVariant;
}

export interface ProcurementDecisionZoneProps {
  p: ProcurementDetail;
  /** Pre-sorted actions (primary → outline/success → destructive). */
  actions: DecisionAction[];
  /** The SoD blocked-gate message, when present (computed by the page). */
  gateMsg: string | null;
  /** #803 FR-APR-031: who decides this routed request, and why — shown to a viewer who may not. */
  routeNote?: string | null;
  /** 0349: why payment is blocked by the approved amount, with the approver's action (or null). */
  ceilingNotice?: React.ReactNode;
  isDraft: boolean;
  isRequester: boolean;
  isApprover: boolean;
  /** Whether the approve/reject notes textarea is shown. */
  showNotes: boolean;
  notesInput: string;
  setNotesInput: (v: string) => void;
  /** O3 inline VI capture toggle. */
  showVICapture: boolean;
  setShowVICapture: (v: boolean) => void;
  submitVICapture: (capture: VendorInvoiceCapture) => void | Promise<void>;
  /** GR/VI standalone capture gating + toggles. */
  canShowGRForm: boolean;
  canShowVIForm: boolean;
  showCreateGR: boolean;
  setShowCreateGR: (v: boolean) => void;
  showCreateVI: boolean;
  setShowCreateVI: (v: boolean) => void;
  /** Stage a GR/VI for the confirm-before-commit dialog. */
  setPendingConfirm: (staged: StagedRecord) => void;
  setMutationError: (v: string | null) => void;
  mutationError: string | null;
  onActionClick: (action: DecisionAction) => void;
  mutations: ReturnType<typeof useProcurementMutations>;
}

export const ProcurementDecisionZone: React.FC<ProcurementDecisionZoneProps> = ({
  p,
  actions,
  gateMsg,
  routeNote = null,
  ceilingNotice = null,
  isDraft,
  isRequester,
  isApprover,
  showNotes,
  notesInput,
  setNotesInput,
  showVICapture,
  setShowVICapture,
  submitVICapture,
  canShowGRForm,
  canShowVIForm,
  showCreateGR,
  setShowCreateGR,
  showCreateVI,
  setShowCreateVI,
  setPendingConfirm,
  setMutationError,
  mutationError,
  onActionClick,
  mutations,
}) => {
  const { t: tProcurement } = useTranslation('procurement');
  // #2061: on a phone the decision actions move into the sticky bottom bar (same handlers,
  // same confirm + SoD gates); the in-flow row is not rendered there, so a decision verb
  // never exists twice in the DOM.
  const isNarrow = useIsNarrow();
  /** Per-status ready copy teaches the relevant SoD rule without changing enforcement. */
  const readyGateMessage = (status: ProcurementStatus, requester: boolean, approver: boolean) => {
    switch (status) {
      case 'Draft':
        return requester
          ? tProcurement(
              'procurementDetail.sodPreannounce',
              'Submitting hands this to another approver — you can\'t approve your own procurement case.',
            )
          : tProcurement('procurementDetail.readyHint.draftOther', 'Ready to submit this procurement for approval.');
      case 'Requested':
        return tProcurement(
          'procurementDetail.readyHint.requested',
          'You may approve or reject this procurement. The requester cannot self-approve. Separation of duties requires a different reviewer.',
        );
      case 'Vendor Invoiced':
        return approver
          ? tProcurement(
              'procurementDetail.readyHint.vendorInvoicedApprover',
              'Payment must be released by a different finance user — the approver can\'t also pay this procurement.',
            )
          : tProcurement(
              'procurementDetail.readyHint.vendorInvoiced',
              'Releasing payment — the approver can\'t also pay (separation of duties). You may mark this as paid below.',
            );
      default:
        return tProcurement(
          'procurementDetail.readyHint.default',
          'Ready to advance. Select an action below to move this procurement to its next stage.',
        );
    }
  };
  // The compact SoD hint remains with the decision controls, after the procurement record's
  // identity, value and supporting evidence. The authority and wording stay unchanged.
  // The Draft-author case is covered by the `sod-pre-announce` line below.
  const showReadyHint = !gateMsg && !routeNote && actions.length > 0 && !(isDraft && isRequester);

  // IxD Change 1 — Notes is progressive-disclosure: NOT shown at rest. When
  // Approve/Reject is available (`showNotes`) a quiet "Add a note" link reveals the
  // optional textarea inline, before the confirm. The note still flows through the
  // existing notesInput → commitTransition path (SoD/transition machine untouched).
  const [notesRevealed, setNotesRevealed] = React.useState(false);

  return (
    <RecordActionZone className="sticky bottom-[var(--phone-nav-height)] z-10 bg-background/95 mb-4">
      <Card data-testid="decision-card">
        <CardPad className="flex flex-col gap-2.5 py-3">
          {/* D6: SoD / readiness hint — co-located with the (absent or present) action
              buttons so the viewer never hunts for the reason they can't act. Condensed
              to ONE muted inline line (IxD Change 1) instead of a boxed banner. */}
          {gateMsg ? (
            <p
              data-testid="sod-blocked-hint"
              className="text-sm text-muted-foreground"
            >
              <b className="font-semibold text-foreground">{tProcurement('decisionZone.sodGate', 'Separation-of-duties gate.')}</b> {gateMsg}
            </p>
          ) : showReadyHint ? (
            <p
              data-testid="sod-ready-hint"
              className="text-sm text-muted-foreground"
            >
              {readyGateMessage(p.status, isRequester, isApprover)}
            </p>
          ) : null}
          {routeNote && (
            <p data-testid="approval-route-note" className="text-sm text-muted-foreground">
              {routeNote}
            </p>
          )}
          {ceilingNotice}

          {/* B-IMP-2 (AC-S6-2): SoD pre-announce for the author on a Draft record.
              The author (requester) is about to submit their own procurement record; they need to know
              that submission hands it to a different approver — self-approval is not allowed.
              This is an AUTHOR-side pre-announce on Draft only; the VIEWER-side SoD hint
              (blocked line at Requested) already handles the non-author blocker path. */}
          {isDraft && isRequester && (
            <p
              data-testid="sod-pre-announce"
              className="text-sm text-muted-foreground"
            >
              {tProcurement('decisionZone.sodPreAnnounce', "Submitting hands this to another approver — you can't approve your own procurement case.")}
            </p>
          )}

          {/* IxD Change 1 — progressive-disclosure Notes. At rest only the quiet
              "Add a note" link shows; clicking it reveals the optional textarea
              inline (no always-on field taking vertical space). */}
          {showNotes && !notesRevealed && (
            <button
              type="button"
              data-testid="procurement-notes-reveal"
              onClick={() => setNotesRevealed(true)}
              className="inline-flex w-fit items-center gap-1 text-sm font-medium text-[hsl(var(--nav-active-text))] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <Icon name="plus" className="size-3.5" />
              {tProcurement('decisionZone.addNote', 'Add a note')} <span className="font-normal text-muted-foreground">({tProcurement('decisionZone.optional', 'optional')})</span>
            </button>
          )}

          {showNotes && notesRevealed && (
              <TextArea
                id="procurement-notes-input"
                data-testid="procurement-notes-input"
                rows={2}
                autoFocus
                label={<>{tProcurement('decisionZone.notes', 'Notes')} <span className="font-normal">({tProcurement('decisionZone.optional', 'optional')})</span></>}
                value={notesInput}
                onChange={setNotesInput}
                placeholder={tProcurement('decisionZone.notePlaceholder', 'Add a note for the approval or rejection…')}
                wrapperClassName="max-w-md"
              />
          )}

          {/* O3 (AC-W3-O3): inline VI capture replaces the "Mark Vendor Invoiced" button
              when the user clicks it, co-locating invoice capture with the transition action. */}
          {showVICapture ? (
            <VIInlineCapture
              hasReceipt={(p.receipts ?? []).length > 0}
              vendorId={p.vendor_id}
              currency={p.currency}
              subcontractPoId={p.is_subcontract ? p.purchase_orders[0]?.id : undefined}
              busy={mutations.transition.isPending || mutations.createInvoice.isPending || mutations.captureVendorInvoice?.isPending || Boolean(mutations.captureSubcontractVendorInvoice?.isPending)}
              onSubmit={submitVICapture}
              onCancel={() => { setShowVICapture(false); setMutationError(null); }}
            />
          ) : actions.length > 0 && !isNarrow ? (
            // D8: actions are pre-sorted (primary → outline/success → destructive) by
            // sortActions() above, so Cancel/Reject always render last in DOM order.
            // The flex-wrap direction preserves this: the destructive action wraps
            // below the primary on narrow layouts, never above it.
            // #2061: below the phone breakpoint the same actions render in the sticky bar.
            <div className="flex flex-wrap gap-2">
              {actions.map((action) => {
                // D10 (AC-W3-D10): block Draft → Requested when there are no line items.
                // Only the Submit Request action (Draft→Requested) is gated; all other
                // actions on later stages are unaffected.
                const isSubmitBlocked =
                  action.to === 'Requested' && isDraft && p.items.length === 0;
                return (
                  <Button
                    key={action.to}
                    // The solid `destructive` fill belongs ONLY inside the confirm
                    // dialog (the system's single solid status fill) — at rest a
                    // destructive action (Reject / Cancel) is a quiet OUTLINE so it
                    // does not compete with the blue primary (the I4 two-solid-fills
                    // tell). onActionClick still reads action.variant for the
                    // dialog tone, so a kept destructive confirm stays red.
                    variant={action.variant === 'destructive' ? 'outline' : action.variant}
                    loading={mutations.transition.isPending}
                    disabled={isSubmitBlocked}
                    onClick={() => onActionClick(action)}
                  >
                    {action.label}
                  </Button>
                );
              })}
            </div>
          ) : null}

          {/* D10 (AC-W3-D10): gate message below the action bar when Draft with no items. */}
          {isDraft && p.items.length === 0 && actions.some((a) => a.to === 'Requested') && (
            <p className="text-sm text-muted-foreground" data-testid="line-items-gate">
              {tProcurement('decisionZone.addLineItem', 'Add at least one line item before submitting.')}
            </p>
          )}

          {/* D17 (AC-IXD-PROC-W5-C3-D17): GR/VI create affordances — demoted to quiet
              ghost links co-located inside the DecisionCard, below the primary CTA.
              The collapsed trigger is a ghost/link (NOT solid blue) so the stage's ONE
              primary CTA is the only blue on screen (One-Blue Rule). The separate
              competing Card containers are removed. The create logic, gating
              (canShowGRForm / canShowVIForm), and role/state predicates are UNCHANGED.
              When the inline form is open, its submit is the only affordance and MAY be
              primary/success — it is the focused task at that point. */}
          {/* GR/VI capture — folded into the shared RecordCaptureForm (refactor:
              procurement-detail-dedup). The standalone GR/VI forms do NOT create
              directly: `onStage` hands a `pendingConfirm`-shaped payload to the
              confirm-before-commit flow (the KEY behavioral difference from the
              PR/RFQ/PO/Payment kinds, which use `onCreate`). The trigger stays a
              quiet ghost link (One-Blue Rule); `onCreate` is never invoked on this
              path so it is a typed no-op. */}
          {canShowGRForm && (
            <div className="border-t border-border/50 pt-3">
              <RecordCaptureTrigger
                kind="goods_receipt"
                open={showCreateGR}
                onOpen={() => setShowCreateGR(true)}
              />
              {showCreateGR && (
                <RecordCaptureForm
                  kind="goods_receipt"
                  items={p.items}
                  projectId={p.project_id}
                  defaultAttribution={purchaseAttribution(p)}
                  busy={mutations.createReceipt.isPending}
                  onCreate={() => Promise.resolve()}
                  onStage={(staged) => {
                    setMutationError(null);
                    setPendingConfirm(staged);
                  }}
                  onClose={() => setShowCreateGR(false)}
                />
              )}
            </div>
          )}

          {canShowVIForm && (
            <div className="border-t border-border/50 pt-3">
              <RecordCaptureTrigger
                kind="vendor_invoice"
                open={showCreateVI}
                onOpen={() => setShowCreateVI(true)}
              />
              {showCreateVI && (
                <RecordCaptureForm
                  kind="vendor_invoice"
                  projectId={p.project_id}
                  hasReceipt={(p.receipts ?? []).length > 0}
                  defaultAttribution={purchaseAttribution(p)}
                  vendorId={p.vendor_id}
                  itemsNet={itemsNetTotal(p.items)}
                  currency={p.currency}
                  subcontractPoId={p.is_subcontract ? p.purchase_orders[0]?.id : undefined}
                  busy={mutations.createInvoice.isPending}
                  onCreate={() => Promise.resolve()}
                  onStage={(staged) => {
                    setMutationError(null);
                    setPendingConfirm(staged);
                  }}
                  onClose={() => setShowCreateVI(false)}
                />
              )}
            </div>
          )}

          {/* Discover CRITICAL 1 (task FIX-1): the GR/VI/quotation record-creation push state
              (idle for PMO-owned orgs; `?? IDLE_PENDING_PUSH` — existing hook mocks predate this
              field). */}
          {(mutations.pendingPush ?? IDLE_PENDING_PUSH).status !== 'idle' && (
            <TaskPushBadge state={mutations.pendingPush ?? IDLE_PENDING_PUSH} />
          )}

          {mutationError && (
            <div role="alert" className="flex items-start gap-2 text-sm text-destructive">
              <Icon name="alert" className="mt-px size-4 shrink-0" />
              <span>{mutationError}</span>
            </div>
          )}
        </CardPad>
      </Card>
      {/* #2061: sticky decision bar on a phone. It reuses this record's own actions and
          `onActionClick` (the confirm dialog + SoD gate are unchanged); no actions = no bar. */}
      <MobileDecisionBar
        label={tProcurement('procurementDetail.decisionBar', 'Procurement decisions')}
        context={`${p.title}${p.code ? ` · ${p.code}` : ''}`}
        actions={showVICapture ? [] : actions.map((action): MobileDecisionAction => ({
          key: action.to,
          label: action.label,
          variant: action.variant,
          loading: mutations.transition.isPending,
          disabled: action.to === 'Requested' && isDraft && p.items.length === 0,
          onSelect: () => onActionClick(action),
        }))}
      />
    </RecordActionZone>
  );
};

ProcurementDecisionZone.displayName = 'ProcurementDecisionZone';

// ---------------------------------------------------------------------------
// O3 (AC-W3-O3): inline VI capture — appears in the action bar when the user
// clicks "Mark Vendor Invoiced", co-locating invoice capture with the transition.
// N1 (AC-W3-N1): Paid is excluded from status options here too.
//
// ⚠ KEEP IN SYNC with RecordCaptureForm.tsx `kind="vendor_invoice"` — the OTHER
// vendor-invoice capture entry point. Both render the SAME four VI fields and share
// the `vi-*` testids (single-sourced in vendorInvoiceTestIds.ts). They intentionally
// keep DISTINCT layouts + submit semantics: this path is transition-coupled (fires
// transition → createInvoice via the "Confirm & Mark Invoiced" success button),
// RecordCaptureForm uses the onStage/onCreate form-submit card. A change to the VI
// FIELD SET (add/remove a field, change status options) must be made in BOTH.
// ---------------------------------------------------------------------------
interface VIInlineCaptureProps {
  busy: boolean;
  /** Settles when the save has ended, refused or not. */
  onSubmit: (capture: VendorInvoiceCapture) => void | Promise<void>;
  onCancel: () => void;
  /** #876 slice 2: the vendor whose default tax treatment pre-fills the bill. */
  vendorId?: string | null;
  /** The purchase's currency: the bill is recorded in it (no conversion), so the amount field names it. */
  currency?: string | null;
  /** A subcontract purchase's PO: its issued BoQ lines, when it has any, replace the free amount (#1513 S7.4). */
  subcontractPoId?: string;
  /** Whether a receipt exists: the form says what can hold the bill. */
  hasReceipt?: boolean;
}

const VIInlineCapture: React.FC<VIInlineCaptureProps> = ({ busy, onSubmit, onCancel, vendorId = null, currency = null, subcontractPoId, hasReceipt = false }) => {
  const { t } = useTranslation();
  const today = useOrgToday();
  // Hidden on an ERP-owned org: the dispatched create never carries it (see groupRefIsPmoAuthored).
  const showGroupRef = groupRefIsPmoAuthored();
  const [viStatus, setViStatus] = React.useState<'Received' | 'Scheduled'>('Received');
  const [invoiceDate, setInvoiceDate] = React.useState(today);
  const rowRef = React.useRef<HTMLDivElement>(null);
  const [refNum, setRefNum] = React.useState('');
  const [groupRef, setGroupRef] = React.useState('');
  const [amtStr, setAmtStr] = React.useState('');
  const [amtError, setAmtError] = React.useState<string | undefined>(undefined);
  // #1513 S7.4: set once the PO has issued lines; the amount is then computed from them, not typed.
  const [bill, setBill] = React.useState<{ lines: SubcontractBillLineInput[]; amount: number } | null>(null);
  const onBillChange = React.useCallback((lines: SubcontractBillLineInput[], amount: number) => {
    setBill({ lines, amount });
    setAmtStr(formatMoneyInputValue(amount));
    setAmtError(undefined);
  }, []);
  const amtErrorId = React.useId();
  const reasonId = React.useId();
  const saving = React.useRef(false);
  // The button that opened this row: focus goes back to it on cancel.
  const [opener] = React.useState(() => document.activeElement as HTMLElement | null);
  // #505: the empty string is "not answered yet", not a value. Submit stays disabled until the
  // control holds one of the two (see `tax` below), so nothing can be recorded with a marker nobody
  // chose. OD-TAX-1 (#548) pre-selects it from the org setting — see the hook call below.
  const [taxTreatmentStr, setTaxTreatmentStr] = React.useState('');
  const [taxAmtStr, setTaxAmtStr] = React.useState('');
  const taxFields = useStandaloneTaxFields(amtStr, taxTreatmentStr, taxAmtStr, setTaxAmtStr);
  // #684: both money drafts group in the viewer's number convention as the user types.
  const amtMask = useMoneyInputMask(amtStr, (next) => {
    setAmtStr(next);
    setAmtError(undefined);
  });

  // The ONE predicate: null ⇒ the tax facts are incomplete ⇒ submit is disabled AND the handler
  // refuses. Disabled-button state and submit guard can therefore never disagree.
  // ⛔ On a FLIPPED org the ERP computes the tax and owns the answer, so PMO does not ask — see
  // `taxIsPmoAuthored`. Asking and then discarding is worse than not asking, and that is what an
  // earlier round of #505 did.
  const pmoAuthorsTax = taxIsPmoAuthored();
  const tax = pmoAuthorsTax ? taxFields.facts : ERP_AUTHORED_TAX;

  // OD-TAX-1 (#548): pre-select the org default into this NEW invoice's basis. Off on a flipped
  // org, where the controls are not rendered and the ERP owns the answer.
  const orgTaxDefault = useOrgTaxDefault();
  useTaxTreatmentPreselect(orgTaxDefault, taxTreatmentStr, setTaxTreatmentStr, pmoAuthorsTax);

  // #876 slice 2 (OD-VWH-1): same pre-fill as RecordCaptureForm — one hook, one field component, two entry points.
  const vendorTax = useVendorTaxDefault(vendorId);
  const nativeTax = useNativeVendorTax({
    vendor: vendorTax, enabled: pmoAuthorsTax, amountRaw: amtStr, treatmentRaw: taxTreatmentStr,
    vatRaw: taxAmtStr, setVatRaw: setTaxAmtStr, vatIsCalculated: taxFields.hasRate,
  });
  const taxAmtMask = useMoneyInputMask(taxAmtStr, (next) => {
    nativeTax.markVatTouched();
    setTaxAmtStr(next);
  });
  const withheldInvalid = pmoAuthorsTax && nativeTax.value === null;

  // #684 (AC-PLC-009): the same parse validates and persists; excess scale never reaches the RPC.
  const amount = parseRecordAmount(amtStr);
  const withholdingHint = pmoAuthorsTax && !amtStr && Boolean(vendorTax?.pphType) && withheldInvalid;
  const noBillLines = bill !== null && bill.lines.length === 0;
  const saveOff = !invoiceDate || !tax || withheldInvalid || noBillLines;
  // #2081: why the save button is off. The tax and the supplier withholding have their own line below the row.
  const reason = !saveOff ? undefined
    : !invoiceDate ? t('procurement:viDateFirst', 'Enter the invoice date first')
      : !amount.ok ? t('procurement:viAmountFirst', 'Enter a valid invoice amount first')
        : !tax || withholdingHint ? undefined
          : withheldInvalid ? t('procurement:viWithheldFirst', 'Enter the invoice amount and the tax withheld first')
            : t('procurement:viLinesFirst', 'Enter a quantity to bill first');

  const save = async (capture: VendorInvoiceCapture) => {
    saving.current = true;
    try { await onSubmit(capture); } finally { saving.current = false; }
  };
  const handleSubmit = () => {
    if (busy || saving.current) return;
    if (!amount.ok) {
      // Drawn before the focus moves: a save from Enter runs outside the key event, where React would draw it later.
      flushSync(() => setAmtError(RECORD_AMOUNT_ERROR));
      amtMask.ref.current?.focus();
      return;
    }
    // The date field marks text it could not read; the form still holds the earlier date, which must not be recorded.
    const dateInput = rowRef.current?.querySelector<HTMLInputElement>(`[data-testid="${VI_FIELD_TEST_IDS.date}"]`);
    if (dateInput?.getAttribute('aria-invalid') === 'true') {
      dateInput.focus();
      return;
    }
    if (saveOff || !tax) return;
    const ref = refNum.trim() || null;
    const amt = amount.amount;
    void save({
      status: viStatus,
      invoiceDate,
      referenceNumber: ref,
      ...(showGroupRef && groupRef.trim() ? { externalRef: groupRef.trim() } : {}),
      amount: amt,
      ...(bill ? { lines: bill.lines } : {}),
      taxTreatment: tax.taxTreatment,
      taxAmount: tax.taxAmount,
      ...(pmoAuthorsTax && taxFields.facts ? { taxRate: taxFields.facts.taxRate, taxBaseNumerator: taxFields.facts.taxBaseNumerator, taxBaseDenominator: taxFields.facts.taxBaseDenominator } : {}),
      ...(pmoAuthorsTax && nativeTax.value?.pphType
        ? { withheldAmount: nativeTax.value.withheldAmount, withheldPphType: nativeTax.value.pphType } : {}),
    });
  };
  // Enter saves after the next render, so a date typed in the date field counts.
  const submitRef = React.useRef(handleSubmit);
  React.useEffect(() => { submitRef.current = handleSubmit; });
  const cancel = () => {
    onCancel();
    focusAfterRow(() => opener);
  };

  return (
    <div
      data-testid="vi-inline-capture"
      ref={rowRef}
      className="flex flex-col gap-3"
      data-line-row="invoice"
      onKeyDown={(event) => {
        if (event.key === 'Enter' && event.defaultPrevented) return; // the date field could not read what was typed
        handleInlineRowKeys(event, {
          busy: () => busy || saving.current,
          onSave: () => window.setTimeout(() => submitRef.current(), 0),
          onCancel: cancel,
        });
      }}
    >
      <BillHoldNotice hasReceipt={hasReceipt} />
      <p className="text-sm font-semibold text-muted-foreground">
        {t('procurementDetail.vendorInvoice.enterDetails', 'Enter the supplier invoice details:')}
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm font-semibold text-muted-foreground">
          {t('procurementDetail.vendorInvoice.invoiceNumber', 'Invoice #')} <span className="font-normal">({t('procurementDetail.vendorInvoice.optional', 'optional')})</span>
          <Input
            type="text"
            value={refNum}
            onChange={(e) => setRefNum(e.target.value)}
            placeholder={t('procurementDetail.vendorInvoice.invoicePlaceholder', 'e.g. INV-2291')}
            maxLength={64}
            data-testid={VI_FIELD_TEST_IDS.ref}
            className="h-8 w-36"
          />
        </label>
        {showGroupRef && (
          <label className="flex flex-col gap-1 text-sm font-semibold text-muted-foreground">
            {t('procurementDetail.groupRef.label', 'Group ref')}{' '}
            <span className="font-normal">{t('procurementDetail.groupRef.optional', '(optional)')}</span>
            <Input
              type="text"
              value={groupRef}
              onChange={(e) => setGroupRef(e.target.value)}
              placeholder={t('procurementDetail.groupRef.placeholder', 'e.g. PRQ-0026100001')}
              maxLength={100}
              data-testid="vendor_invoice-group-ref-input"
              className="h-8 w-36"
            />
          </label>
        )}
        <label className="flex flex-col gap-1 text-sm font-semibold text-muted-foreground">
          {t('procurementDetail.vendorInvoice.amountOptional', 'Amount (optional)')}{currency ? ` · ${currency}` : null}
          <Input
            type="text"
            inputMode="decimal"
            ref={amtMask.ref}
            value={amtStr}
            onChange={amtMask.onChange}
            readOnly={bill !== null}
            aria-invalid={amtError ? true : undefined}
            aria-describedby={amtError ? amtErrorId : undefined}
            placeholder="0"
            data-testid={VI_FIELD_TEST_IDS.amount}
            className="h-8 w-28 tabular-nums"
          />
        </label>
        <SelectField
          label={t('procurementDetail.vendorInvoice.invoiceStatus', 'Invoice status')}
          value={viStatus}
          onChange={(value) => setViStatus(value as 'Received' | 'Scheduled')}
          data-testid={VI_FIELD_TEST_IDS.status}
          wrapperClassName="w-40"
          options={[
            { value: 'Received', label: t('procurementDetail.vendorInvoice.received', 'Received') },
            { value: 'Scheduled', label: t('procurementDetail.vendorInvoice.scheduled', 'Scheduled') },
          ]}
        />
        <DateField
          label={t('procurementDetail.vendorInvoice.invoiceDate', 'Invoice date')}
          value={invoiceDate}
          onChange={setInvoiceDate}
          data-testid={VI_FIELD_TEST_IDS.date}
        />
        {/* #505: the tax treatment — REQUIRED, and deliberately unselected at rest. The recorded
            `amount` above is ambiguous without it and no later inference recovers the answer.
            Hidden entirely on a flipped org, where the ERP owns the answer (`taxIsPmoAuthored`). */}
        {pmoAuthorsTax && (
        <>
        <TaxRateFields fields={taxFields} />
        <div className="min-w-[180px] flex-1">
          <FormGrid>
            <SelectField
              fullWidth
              label={t('procurementDetail.vendorInvoice.taxTreatment', 'Tax treatment')}
              value={taxTreatmentStr}
              onChange={setTaxTreatmentStr}
              data-testid={VI_FIELD_TEST_IDS.taxTreatment}
              options={[
                { value: '', label: t('procurementDetail.vendorInvoice.taxTreatmentPlaceholder', 'Select tax treatment') },
                ...TAX_TREATMENT_OPTIONS.map((o) => ({
                  value: o.value,
                  label: o.value === 'inclusive'
                    ? t('procurementDetail.vendorInvoice.taxInclusive', 'Inclusive: VAT included')
                    : t('procurementDetail.vendorInvoice.taxExclusive', 'Exclusive: VAT added'),
                })),
              ]}
              helper={t('procurementDetail.vendorInvoice.taxTreatmentHelper', 'Inclusive: VAT is already in the bill amount. Exclusive: VAT is added to it.')}
            />
          </FormGrid>
        </div>
        <label className="flex flex-col gap-1 text-sm font-semibold text-muted-foreground">
          {t('procurementDetail.vendorInvoice.taxAmount', 'Tax amount')}
          <Input
            type="text"
            inputMode="decimal"
            ref={taxAmtMask.ref}
            value={taxAmtStr}
            readOnly={taxFields.hasRate}
            onChange={taxAmtMask.onChange}
            placeholder="0"
            data-testid={VI_FIELD_TEST_IDS.taxAmount}
            aria-describedby={nativeTax.vatSuggestion ? 'vi-inline-tax-amount-basis' : undefined}
            className="h-8 w-28 tabular-nums"
          />
        </label>
        <TaxSuggestedFrom id="vi-inline-tax-amount-basis" suggestion={nativeTax.vatSuggestion} />
        <NativeWithholdingField formId="vi-inline" tax={nativeTax} currency={currency} />
        </>
        )}
        {subcontractPoId && <SubcontractBillLines poId={subcontractPoId} currency={currency ?? ''} onChange={onBillChange} />}
        {reason && <span id={reasonId} className="self-center text-control text-muted-foreground">{reason}</span>}
        <Button
          variant="primary"
          size="sm"
          loading={busy}
          disabled={saveOff}
          aria-describedby={saveOff ? reasonId : undefined}
          data-testid="btn-submit-vi-capture"
          onClick={handleSubmit}
        >
          {t('procurementDetail.vendorInvoice.confirmMarkInvoiced', 'Confirm & mark invoiced')}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          data-testid="btn-cancel-vi-capture"
          onClick={cancel}
        >
          {t('financeCopy.cancel', 'Cancel')}
        </Button>
      </div>
      {/* #505: say WHY submit is blocked rather than leaving a dead button. Also the a11y hint —
          the tax fields carry no `required` attribute (the select's empty option is the unanswered
          state), so this line is the programmatic explanation. */}
      <FieldError id={amtErrorId}>{amtError}</FieldError>
      {withholdingHint && (
        <p id={reason || !tax ? undefined : reasonId} role="status" className="text-sm text-muted-foreground">
          {t('procurementDetail.withholdingNeedsAmount', 'Enter the bill amount to calculate the supplier withholding.')}
        </p>
      )}
      {!tax && (
        <p id={reason ? undefined : reasonId} data-testid={VI_FIELD_TEST_IDS.taxRequiredHint} className="text-sm text-muted-foreground">
          {t('procurement:viTaxRequiredHint', VI_TAX_REQUIRED_HINT)}
        </p>
      )}
    </div>
  );
};
