/**
 * useProcurementRecordMutations — mutation hook for the four new ERP-canonical record types
 * (purchase_requests / rfqs / purchase_orders / payments) + their file uploads.
 *
 * Mirrors the shape of `useProcurementMutations` (useProcurementDetail.ts):
 *   - each mutation calls the `repositories.procurement.*` seam (task FIX-1, Discover CRITICAL 1 —
 *     was calling the DAL directly, which bypassed Slice 1's `routeDomainWrite('procurement')`
 *     guard and local-wrote with a false success on a flipped org)
 *   - each invalidates ['procurement', orgId, id] on success so the detail page refetches
 *   - errors propagate as ProcurementError (code preserved) for classifyMutationError
 *   - a shared `pendingPush` state surfaces pushing/pushed/push-failed for the capture UI
 *     (TaskPushBadge, the P1 idiom) — stays idle for PMO-owned orgs
 *
 * BLOCK 2 (MONEY-CRITICAL, ADR-0058): each create takes the caller's `intent` — the command
 * identity minted ONCE per capture-form session and passed VERBATIM on every attempt, so a retry
 * after a lost response reconciles the already-committed ERP doc instead of POSTing a second money
 * document. The hook never mints it: only the UI knows where one user intent ends.
 *
 * org_id is NEVER sent — the security-definer RPCs re-assert auth context. (ADR-0016/0017)
 */

import { useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import {
  repositories,
  type ProcurementError,
  type PurchaseRequestRow,
  type RfqRow,
  type PurchaseOrderRow,
  type PaymentRow,
} from '@/src/lib/repositories';
import { routeDomainWrite } from '@/src/lib/adapterSeam/ownershipCache';
import {
  IDLE_PENDING_PUSH,
  beginPush,
  pendingPushAfterWrite,
  type PendingPushState,
} from '@/src/lib/adapterSeam/pendingPush';
import { cachedProcurementProjectId, invalidateProcurementCase, procurementDetailKey } from '@/src/hooks/procurementQueryKeys';
import type { CommandIntent } from '@/src/lib/repositories/types';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';
import { useOrgId } from '@/src/hooks/useOrgId';
import type {
  AccountingReferenceEntity, AccountingReferenceImportRow, AttachFileInput, DecideStepInput, MatchLineInput, PaymentExportCursor, PaymentHistoryImportRow,
  PaymentHistorySaveInput, PaymentListCandidateCursor, PaymentListCursor, PaymentListDecision, PaymentListItemInput, PaymentRequestFields, PaymentRequestHandling,
  PaymentRequestListCursor, PaymentRequestListFilter, PaymentRequestNamedStep, PaymentRequestSettingsInput, RecordListPaymentInput, RequiredDocumentInput,
  UploadFileInput, WithheldTaxType,
} from '@/src/lib/paymentRequests/contract';

// ---------------------------------------------------------------------------
// Query key factory — org-scoped (mirrors useProcurementDetail shape)
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Input shapes (mirrored to RecordCaptureForm for type safety)
// ---------------------------------------------------------------------------

export interface CreatePurchaseRequestInput {
  /** #769: optional parent-group number (`external_ref`). */
  externalRef?: string | null;
  /** BLOCK 2: the per-INTENT command identity — the SAME value on every retry (see CommandIntent). */
  intent?: CommandIntent;
  referenceNumber: string | null;
  status: string | null;
  date: string | null;
  amount: number | null;
}

export interface CreateRfqInput {
  /** BLOCK 2: the per-INTENT command identity — the SAME value on every retry (see CommandIntent). */
  intent?: CommandIntent;
  referenceNumber: string | null;
  status: string | null;
  date: string | null;
  amount: number | null;
}

export interface CreatePurchaseOrderInput {
  /** #769: optional parent-group number (`external_ref`). */
  externalRef?: string | null;
  /** BLOCK 2: the per-INTENT command identity — the SAME value on every retry (see CommandIntent). */
  intent?: CommandIntent;
  referenceNumber: string | null;
  status: string | null;
  date: string | null;
  amount: number | null;
}

export interface CreatePaymentInput {
  /** BLOCK 2: the per-INTENT command identity — the SAME value on every retry (see CommandIntent). */
  intent?: CommandIntent;
  invoiceId: string | null;
  referenceNumber: string | null;
  status: string | null;
  date: string | null;
  amount: number | null;
  /** #1505 P8: the Odoo payment journal chosen on the form (omitted = the organisation default). */
  journalId?: string;
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

/**
 * Returns create-mutations for the four new record types, each invalidating the
 * detail query on success. File uploads reuse `useProcurementFiles` from the calling
 * component (ProcurementFilesSubsection already supports all ProcPhase values).
 */
export function useProcurementRecordMutations(procurementId: string) {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;

  const invalidateDetail = () => {
    invalidateProcurementCase(qc, orgId, procurementId, [cachedProcurementProjectId(qc, orgId, procurementId)]);
    qc.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, procurementId] });
  };

  // Shared pending-push state across the four record-creation kinds — only one capture form is
  // open at a time (LedgerCaptureRow, task FIX-1). Stays idle for PMO-owned orgs.
  const [pendingPush, setPendingPush] = useState<PendingPushState>(IDLE_PENDING_PUSH);
  // FR-ECA-030: a payment on a purchase ordered before the ERP connection is recorded in PMO (the repository routes it
  // there), so it has no push state. The flag rides the loaded detail; the other kinds on that case are still sent.
  const isPreCutover = () =>
    qc.getQueriesData<{ pre_cutover?: boolean }>({ queryKey: procurementDetailKey(orgId, procurementId) }).some(([, d]) => d?.pre_cutover === true);
  const handlers = (payment: boolean, doneJob?: 'PUR-1' | 'PUR-3') => {
    const isExternal = () => routeDomainWrite('procurement') === 'external' && !(payment && isPreCutover());
    return {
      onMutate: () => {
        if (isExternal()) {
          qc.setQueryData(['procurement-item-eligibility', orgId, procurementId], false);
          setPendingPush(beginPush(IDLE_PENDING_PUSH));
        }
      },
      onSuccess: () => {
        invalidateDetail();
        if (doneJob) safeTrack(() => trackJobDone(doneJob));
        if (isExternal()) setPendingPush(pendingPushAfterWrite('external', { ok: true }));
      },
      onError: (err: unknown) => {
        if (isExternal()) {
          qc.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, procurementId] });
          setPendingPush(pendingPushAfterWrite('external', { ok: false, err }));
        }
      },
    };
  };

  const createPurchaseRequestMut = useMutation<
    PurchaseRequestRow,
    ProcurementError,
    CreatePurchaseRequestInput
  >({
    mutationFn: ({ referenceNumber, status, date, amount, intent, externalRef }) =>
      externalRef
        ? repositories.procurement.createPurchaseRequest(procurementId, referenceNumber, status, date, amount, intent, externalRef)
        : repositories.procurement.createPurchaseRequest(procurementId, referenceNumber, status, date, amount, intent),
    ...handlers(false),
  });

  const createRfqMut = useMutation<RfqRow, ProcurementError, CreateRfqInput>({
    mutationFn: ({ referenceNumber, status, date, amount, intent }) =>
      repositories.procurement.createRfq(procurementId, referenceNumber, status, date, amount, intent),
    ...handlers(false, 'PUR-1'),
  });

  const createPurchaseOrderMut = useMutation<
    PurchaseOrderRow,
    ProcurementError,
    CreatePurchaseOrderInput
  >({
    mutationFn: ({ referenceNumber, status, date, amount, intent, externalRef }) =>
      externalRef
        ? repositories.procurement.createPurchaseOrder(procurementId, referenceNumber, status, date, amount, intent, externalRef)
        : repositories.procurement.createPurchaseOrder(procurementId, referenceNumber, status, date, amount, intent),
    ...handlers(false, 'PUR-3'),
  });

  const createPaymentMut = useMutation<PaymentRow, ProcurementError, CreatePaymentInput>({
    mutationFn: ({ invoiceId, referenceNumber, status, date, amount, intent, journalId }) =>
      journalId
        ? repositories.procurement.createPayment(procurementId, invoiceId, referenceNumber, status, date, amount, intent, journalId)
        : repositories.procurement.createPayment(procurementId, invoiceId, referenceNumber, status, date, amount, intent),
    ...handlers(true),
  });

  return {
    createPurchaseRequest: createPurchaseRequestMut,
    createRfq: createRfqMut,
    createPurchaseOrder: createPurchaseOrderMut,
    createPayment: createPaymentMut,
    pendingPush,
  };
}

// ---------------------------------------------------------------------------
// Payment requests, payment lists and accounting references: one hook entry for each function of `paymentRequests/contract.ts`.
// A caller reads a hook only while the switch is on, so each read takes `enabled`.
// ---------------------------------------------------------------------------

type OrgKey = string | undefined;
export const paymentRequestKeys = {
  all: (orgId: OrgKey) => ['payment-requests', orgId] as const,
  settings: (orgId: OrgKey) => ['payment-requests', orgId, 'settings'] as const,
  list: (orgId: OrgKey, filter: PaymentRequestListFilter) => ['payment-requests', orgId, 'list', filter] as const,
  detail: (orgId: OrgKey, id: string | undefined) => ['payment-requests', orgId, 'request', id] as const,
  context: (orgId: OrgKey, input: object) => ['payment-requests', orgId, 'context', input] as const,
  fastTrackBills: (orgId: OrgKey) => ['payment-requests', orgId, 'fast-track-bills'] as const,
  billFiles: (orgId: OrgKey, procurementId: string | undefined) => ['payment-requests', orgId, 'bill-files', procurementId] as const,
  importResult: (orgId: OrgKey, batchId: string | null | undefined) => ['payment-requests', orgId, 'import-result', batchId] as const,
  counts: (orgId: OrgKey, month: string) => ['payment-requests', orgId, 'counts', month] as const,
};
export const paymentListKeys = {
  all: (orgId: OrgKey) => ['payment-lists', orgId] as const,
  list: (orgId: OrgKey) => ['payment-lists', orgId, 'list'] as const,
  detail: (orgId: OrgKey, id: string | undefined) => ['payment-lists', orgId, 'detail', id] as const,
  candidates: (orgId: OrgKey, listId: string | undefined, search: string) => ['payment-lists', orgId, 'candidates', listId, search] as const,
};

export function usePaymentRequestSettings(enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.settings(orgId), queryFn: () => repositories.paymentRequests.readSettings(), enabled: Boolean(orgId) && enabled });
}

export function usePaymentRequests(filter: PaymentRequestListFilter = {}, enabled = true) {
  const orgId = useOrgId();
  return useInfiniteQuery({
    queryKey: paymentRequestKeys.list(orgId, filter), queryFn: ({ pageParam }) => repositories.paymentRequests.list(filter, pageParam),
    initialPageParam: null as PaymentRequestListCursor | null, getNextPageParam: (page) => page.next_cursor ?? undefined, enabled: Boolean(orgId) && enabled,
  });
}

export function usePaymentRequest(id: string | undefined, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.detail(orgId, id), queryFn: () => repositories.paymentRequests.get(id!), enabled: Boolean(orgId && id) && enabled });
}

export function usePaymentRequestContext(input: Parameters<typeof repositories.paymentRequests.context>[0], enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.context(orgId, input), queryFn: () => repositories.paymentRequests.context(input), enabled: Boolean(orgId) && enabled });
}

export function useFastTrackBills(enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.fastTrackBills(orgId), queryFn: () => repositories.paymentRequests.fastTrackBills(), enabled: Boolean(orgId) && enabled });
}

export function usePaymentRequestBillFiles(procurementId: string | undefined, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.billFiles(orgId, procurementId), queryFn: () => repositories.paymentRequests.billFiles(procurementId!), enabled: Boolean(orgId && procurementId) && enabled });
}

/** Null reads the last import of the organisation. */
export function usePaymentRequestImportResult(batchId: string | null | undefined, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.importResult(orgId, batchId), queryFn: () => repositories.paymentRequests.importResult(batchId!), enabled: Boolean(orgId) && batchId !== undefined && enabled });
}

/** `month` is any date of the month, YYYY-MM-DD. */
export function usePaymentRequestCounts(month: string, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentRequestKeys.counts(orgId, month), queryFn: () => repositories.accountingReferences.krCounts(month), enabled: Boolean(orgId) && enabled });
}

export function usePaymentLists(enabled = true) {
  const orgId = useOrgId();
  return useInfiniteQuery({
    queryKey: paymentListKeys.list(orgId), queryFn: ({ pageParam }) => repositories.paymentLists.list(pageParam),
    initialPageParam: null as PaymentListCursor | null, getNextPageParam: (page) => page.next_cursor ?? undefined, enabled: Boolean(orgId) && enabled,
  });
}

export function usePaymentList(id: string | undefined, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: paymentListKeys.detail(orgId, id), queryFn: () => repositories.paymentLists.get(id!), enabled: Boolean(orgId && id) && enabled });
}

export function usePaymentListCandidates(listId: string | undefined, search: string, enabled = true) {
  const orgId = useOrgId();
  return useInfiniteQuery({
    queryKey: paymentListKeys.candidates(orgId, listId, search), queryFn: ({ pageParam }) => repositories.paymentLists.candidates(listId!, search, pageParam),
    initialPageParam: null as PaymentListCandidateCursor | null, getNextPageParam: (page) => page.next_cursor ?? undefined, enabled: Boolean(orgId && listId) && enabled,
  });
}

/** Refreshes each root of the signed-in organisation. A request moves a purchase, a bill and what waits for a person, so those follow. */
function useRefresh(roots: readonly string[]) {
  const qc = useQueryClient();
  const orgId = useOrgId();
  return () => { for (const root of roots) void qc.invalidateQueries({ queryKey: [root, orgId] }); };
}
const REQUEST_ROOTS = ['payment-requests'] as const;
/** A purchase gives the references of its invoices and payments, so it is read again too. */
const REFERENCE_ROOTS = ['payment-requests', 'procurement'] as const;
const DECISION_ROOTS = ['payment-requests', 'waiting-decisions', 'procurement', 'procurements'] as const;
const LIST_ROOTS = ['payment-lists', 'waiting-decisions'] as const;
const PAYMENT_ROOTS = ['payment-lists', 'payment-requests', 'procurement', 'procurements', 'expense-claims'] as const;

export function usePaymentRequestMutations() {
  const orgId = useOrgId();
  const own = { onSuccess: useRefresh(REQUEST_ROOTS) };
  const wide = { onSuccess: useRefresh(DECISION_ROOTS) };
  const requests = repositories.paymentRequests;
  return {
    saveSettings: useMutation({ mutationFn: (input: PaymentRequestSettingsInput) => requests.saveSettings(input), ...own }),
    saveRequiredDocument: useMutation({ mutationFn: (input: RequiredDocumentInput) => requests.saveRequiredDocument(input), ...own }),
    archiveRequiredDocument: useMutation({ mutationFn: (id: string) => requests.archiveRequiredDocument(id), ...own }),
    saveDraft: useMutation({ mutationFn: ({ fields, ...ids }: { fields: PaymentRequestFields; requestId?: string | null; clientRequestId?: string | null }) => requests.saveDraft(fields, ids), ...own }),
    attach: useMutation({ mutationFn: (input: AttachFileInput) => requests.attach(input), ...own }),
    upload: useMutation({ mutationFn: (input: Omit<UploadFileInput, 'orgId'>) => requests.upload({ orgId: orgId!, ...input }), ...own }),
    detach: useMutation({ mutationFn: ({ documentId, fileId }: { documentId: string; fileId: string }) => requests.detach(documentId, fileId), ...own }),
    send: useMutation({ mutationFn: (id: string) => requests.send(id), ...wide }),
    cancel: useMutation({ mutationFn: ({ id, reason }: { id: string; reason?: string | null }) => requests.cancel(id, reason), ...wide }),
    decide: useMutation({ mutationFn: (input: DecideStepInput) => requests.decide(input), ...wide }),
    recordMatchLines: useMutation({ mutationFn: ({ requestId, lines, seen }: { requestId: string; lines: readonly MatchLineInput[]; seen: string }) => requests.recordMatchLines(requestId, lines, seen), ...own }),
    saveStepPeople: useMutation({ mutationFn: ({ step, userIds, expectedUserIds }: { step: PaymentRequestNamedStep; userIds: readonly string[]; expectedUserIds?: readonly string[] | null }) => requests.saveStepPeople(step, userIds, expectedUserIds), ...wide }),
    refreshHolders: useMutation({ mutationFn: () => requests.refreshHolders(), ...wide }),
    takeOver: useMutation({ mutationFn: (id: string) => requests.takeOver(id), ...wide }),
    linkOrder: useMutation({ mutationFn: ({ id, procurementId }: { id: string; procurementId: string }) => requests.linkOrder(id, procurementId), ...wide }),
    moveRoute: useMutation({ mutationFn: ({ id, handling, reason }: { id: string; handling: PaymentRequestHandling; reason: string }) => requests.moveRoute(id, handling, reason), ...wide }),
    setFirstPaymentTax: useMutation({ mutationFn: ({ invoiceId, withheldType, withheldAmount }: { invoiceId: string; withheldType: WithheldTaxType | null; withheldAmount: number }) => requests.setFirstPaymentTax(invoiceId, withheldType, withheldAmount), ...wide }),
    /** Read at the moment of the push to the connected system, so it is not a cached query. */
    erpBillFacts: useMutation({ mutationFn: (id: string) => requests.erpBillFacts(id) }),
    importPreview: useMutation({ mutationFn: (rows: readonly PaymentHistoryImportRow[]) => requests.importPreview(rows) }),
    importSave: useMutation({ mutationFn: (input: PaymentHistorySaveInput) => requests.importSave(input), ...own }),
  };
}

export function usePaymentListMutations() {
  const own = { onSuccess: useRefresh(LIST_ROOTS) };
  const lists = repositories.paymentLists;
  return {
    create: useMutation({ mutationFn: ({ title, plannedDate }: { title: string; plannedDate?: string | null }) => lists.create(title, plannedDate), ...own }),
    addFromPurchases: useMutation({ mutationFn: ({ listId, purchaseIds }: { listId: string; purchaseIds: readonly string[] }) => lists.addFromPurchases(listId, purchaseIds), ...own }),
    addItems: useMutation({ mutationFn: ({ listId, items }: { listId: string; items: readonly PaymentListItemInput[] }) => lists.addItems(listId, items), ...own }),
    remove: useMutation({ mutationFn: ({ lineId, comment }: { lineId: string; comment?: string }) => lists.remove(lineId, comment), ...own }),
    move: useMutation({ mutationFn: ({ lineId, position }: { lineId: string; position: number }) => lists.move(lineId, position), ...own }),
    setDate: useMutation({ mutationFn: ({ lineId, plannedDate }: { lineId: string; plannedDate: string | null }) => lists.setDate(lineId, plannedDate), ...own }),
    setPlannedDate: useMutation({ mutationFn: ({ listId, plannedDate }: { listId: string; plannedDate: string | null }) => lists.setPlannedDate(listId, plannedDate), ...own }),
    send: useMutation({ mutationFn: ({ listId, deciderId }: { listId: string; deciderId: string }) => lists.send(listId, deciderId), ...own }),
    recall: useMutation({ mutationFn: (listId: string) => lists.recall(listId), ...own }),
    decide: useMutation({ mutationFn: ({ lineId, decision, comment }: { lineId: string; decision: PaymentListDecision; comment?: string | null }) => lists.decide(lineId, decision, comment), ...own }),
    markRestPay: useMutation({ mutationFn: (listId: string) => lists.markRestPay(listId), ...own }),
    recordPayment: useMutation({ mutationFn: (input: RecordListPaymentInput) => lists.recordPayment(input), onSuccess: useRefresh(PAYMENT_ROOTS) }),
  };
}

export function useAccountingReferenceMutations() {
  const own = { onSuccess: useRefresh(REFERENCE_ROOTS) };
  const references = repositories.accountingReferences;
  return {
    set: useMutation({ mutationFn: ({ entity, entityId, reference }: { entity: AccountingReferenceEntity; entityId: string; reference: string }) => references.set(entity, entityId, reference), ...own }),
    importPreview: useMutation({ mutationFn: (rows: readonly AccountingReferenceImportRow[]) => references.importPreview(rows) }),
    importSave: useMutation({ mutationFn: (rows: readonly AccountingReferenceImportRow[]) => references.importSave(rows), ...own }),
    /** One page of the export. The caller asks again with `next_cursor`. */
    exportRows: useMutation({ mutationFn: ({ from, to, cursor }: { from: string; to: string; cursor?: PaymentExportCursor | null }) => references.exportRows(from, to, cursor) }),
  };
}
