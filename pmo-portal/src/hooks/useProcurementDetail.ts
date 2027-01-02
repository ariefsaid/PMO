import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useOptionalRealRole } from '@/src/auth/impersonation';
import { safeTrack, trackJobDone, trackPurchaseApproved } from '@/src/lib/analytics';
import {
  repositories,
  type ProcurementError,
  type ProcurementDetail,
  type ProcurementStatus,
  type ProcurementReceiptRow,
  type ProcurementInvoiceRow,
  type CreateInvoiceInput,
  type CaptureVendorInvoiceInput,
} from '@/src/lib/repositories';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { routeDomainWrite } from '@/src/lib/adapterSeam/ownershipCache';
import {
  IDLE_PENDING_PUSH,
  beginPush,
  pendingPushAfterWrite,
  type PendingPushState,
} from '@/src/lib/adapterSeam/pendingPush';
import type { Tables } from '@/src/lib/supabase/database.types';
import type { CommandIntent, CaptureSubcontractVendorInvoiceInput } from '@/src/lib/repositories/types';
import type { ReceiptLineInput } from '@/src/lib/repositories/contracts/procurement';
import { efakturRefusal } from '@/src/lib/efaktur';
import { useStartRecordFolder } from '@/src/hooks/useStartRecordFolder';
import { subcontractKeys } from '@/src/hooks/useSubcontract';
import { procurementDetailQuery } from '@/src/lib/routeQueries/recordDetails';
import { procurementDetailKey, cachedProcurementProjectId, invalidateProcurementCase } from '@/src/hooks/procurementQueryKeys';

type BillCoverInput = Parameters<typeof repositories.procurement.saveBillCover>[0];

// ---------------------------------------------------------------------------
// Query key factory — org-scoped (mirrors useBudget pattern, AC-816)
// ---------------------------------------------------------------------------


// ---------------------------------------------------------------------------
// Read hook (C1)
// ---------------------------------------------------------------------------

/**
 * Fetches the full procurement detail (header + quotations + receipts + invoices).
 * Cache key is scoped to the org and actor because approval eligibility is caller-specific.
 * Disabled when orgId or id are falsy.
 */
export function useProcurementDetail(id: string | undefined, opts?: { lean?: boolean }) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;

  return useQuery<ProcurementDetail>({
    ...(opts?.lean
      ? { queryKey: [...procurementDetailKey(orgId, id), currentUser?.id, currentUser?.role, 'lean'], queryFn: () => repositories.procurement.get(id!, { lean: true }) }
      : procurementDetailQuery(orgId, id, currentUser?.id, currentUser?.role)),
    enabled: Boolean(orgId && id),
  });
}

// ---------------------------------------------------------------------------
// Mutation hook (C2) — transition + child-creation; each invalidates detail key
// ---------------------------------------------------------------------------

/**
 * All procurement lifecycle mutations for a single procurement.
 * Each mutation invalidates ['procurement', orgId, id] on success (AC-816).
 *
 * task FIX-1 (Discover CRITICAL 1): createQuotation/createReceipt/createInvoice now call the
 * `repositories.procurement.*` seam (not the DAL directly) — Slice 1 already wired that seam's
 * `routeDomainWrite('procurement')` guard, so a flipped org's write now genuinely dispatches
 * externally instead of silently local-writing with a false success. `transition` also moves onto
 * the same seam for architectural consistency (ADR-0017) — `repositories.procurement.transition`
 * carries NO routing guard and always stays on the direct DAL (task 4.9's ruling, FR-ENA-101/073).
 */
export function useProcurementMutations(id: string) {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const realRole = useOptionalRealRole();

  const invalidateDetail = () => {
    invalidateProcurementCase(queryClient, orgId, id, [cachedProcurementProjectId(queryClient, orgId, id)]);
    queryClient.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, id] });
  };

  // The shared pending-push state for this procurement's record-creation writes (quotation/GR/VI —
  // the ones that actually route external per FR-ENA-131). Single (not per-id) because only one
  // capture affordance is open at a time on the detail page. Stays idle for PMO-owned orgs.
  const [pendingPush, setPendingPush] = useState<PendingPushState>(IDLE_PENDING_PUSH);
  // FR-ECA-030: a purchase ordered before the ERP connection is recorded in PMO (the repository routes it there), so it has
  // no push state to show. The flag rides the loaded detail.
  const isPreCutover = () =>
    queryClient.getQueriesData<ProcurementDetail>({ queryKey: procurementDetailKey(orgId, id) }).some(([, d]) => d?.pre_cutover === true);
  const isExternal = () => routeDomainWrite('procurement') === 'external' && !isPreCutover();

  // Error type is ProcurementError so consumers can read `.code` (P0001 /
  // 42501) type-safely and classify the toast (no code-dropping).
  const startRecordFolder = useStartRecordFolder();
  const transition = useMutation<void, ProcurementError, { to: ProcurementStatus; notes?: string }>({
    mutationFn: ({ to, notes }) => repositories.procurement.transition(id, to, notes),
    onSuccess: (_data, { to }) => {
      invalidateDetail();
      // #1020: `pr_number` is stamped by the transition into Requested — it is the number the case's
      // folder is named by. Start the (fire-and-forget) folder step now; any other target status
      // starts nothing, and the transition result is never touched by what the folder does.
      if (to === 'Requested') startRecordFolder({ kind: 'procurement', id });
      if (to === 'Approved') safeTrack(() => trackPurchaseApproved(realRole ?? 'unknown'));
      if (to === 'Approved' || to === 'Rejected') safeTrack(() => { trackJobDone('PM-2'); trackJobDone('CF-AP-6'); trackJobDone('DIR-2'); });
      if (to === 'Rejected') safeTrack(() => trackJobDone('PM-3'));
      if (to === 'Paid') safeTrack(() => trackJobDone('AP-2'));
      if (to === 'Ordered') safeTrack(() => trackJobDone('PUR-3'));
      if (to === 'Requested') safeTrack(() => trackJobDone('ENG-3'));
    },
  });

  const createQuotation = useMutation<
    Tables<'procurement_quotations'>,
    ProcurementError,
    { vendorId: string; totalAmount: number; receivedDate: string; intent?: CommandIntent }
  >({
    mutationFn: ({ vendorId, totalAmount, receivedDate, intent }) =>
      repositories.procurement.createQuotation(id, vendorId, totalAmount, receivedDate, intent),
    onMutate: () => {
      if (isExternal()) {
        queryClient.setQueryData(['procurement-item-eligibility', orgId, id], false);
        setPendingPush(beginPush(IDLE_PENDING_PUSH));
      }
    },
    onSuccess: () => {
      invalidateDetail();
      if (isExternal()) setPendingPush(pendingPushAfterWrite('external', { ok: true }));
    },
    onError: (err) => {
      if (isExternal()) {
        queryClient.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, id] });
        setPendingPush(pendingPushAfterWrite('external', { ok: false, err }));
      }
    },
  });

  const createReceipt = useMutation<
    ProcurementReceiptRow,
    ProcurementError,
    { status: 'Partial' | 'Complete'; receiptDate: string; referenceNumber?: string | null; intent?: CommandIntent; receiptLines?: ReceiptLineInput[] }
  >({
    mutationFn: ({ status, receiptDate, referenceNumber, intent, receiptLines }) =>
      receiptLines
        ? repositories.procurement.createReceipt(id, status, receiptDate, referenceNumber, intent, receiptLines)
        : repositories.procurement.createReceipt(id, status, receiptDate, referenceNumber, intent),
    onMutate: () => {
      if (isExternal()) {
        queryClient.setQueryData(['procurement-item-eligibility', orgId, id], false);
        setPendingPush(beginPush(IDLE_PENDING_PUSH));
      }
    },
    onSuccess: () => {
      invalidateDetail();
      // The Finance hub lists orders with goods left to receive: a recorded receipt changes that list.
      void queryClient.invalidateQueries({ queryKey: ['orders-to-receive', orgId] });
      safeTrack(() => trackJobDone('PUR-4'));
      if (isExternal()) setPendingPush(pendingPushAfterWrite('external', { ok: true }));
    },
    onError: (err) => {
      if (isExternal()) {
        queryClient.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, id] });
        setPendingPush(pendingPushAfterWrite('external', { ok: false, err }));
      }
    },
  });

  // #505: `taxTreatment` + `taxAmount` are REQUIRED mutation variables (the mirror of 0196's NOT NULL
  // columns) — a call site that omits either does not compile. `procurementId` is supplied here from
  // the hook's own `id`, so it is Omit-ed from the caller's variables. Also Omit-ed: `importKey` /
  // `importBatchId` / `importedAt` — import provenance the historical-import path stamps server-side
  // (procurementCycle/commit.ts); the UI mutation has no business setting them (code-quality follow-up).
  const createInvoice = useMutation<
    ProcurementInvoiceRow,
    ProcurementError,
    Omit<CreateInvoiceInput, 'procurementId' | 'importKey' | 'importBatchId' | 'importedAt'> & {
      intent?: CommandIntent;
    }
  >({
    mutationFn: ({ intent, ...input }) =>
      repositories.procurement.createInvoice({ ...input, procurementId: id }, intent),
    onMutate: () => {
      if (isExternal()) {
        queryClient.setQueryData(['procurement-item-eligibility', orgId, id], false);
        setPendingPush(beginPush(IDLE_PENDING_PUSH));
      }
    },
    onSuccess: () => {
      invalidateDetail();
      safeTrack(() => trackJobDone('PUR-5'));
      if (isExternal()) setPendingPush(pendingPushAfterWrite('external', { ok: true }));
    },
    onError: (err) => {
      if (isExternal()) {
        queryClient.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, id] });
        setPendingPush(pendingPushAfterWrite('external', { ok: false, err }));
      }
    },
  });

  // harden #2: atomic VI capture — transition→Vendor Invoiced + invoice-create + status-event in ONE
  // RPC (SoD reused, not bypassed). Replaces the old two-write FE sequence that could advance the
  // case with no invoice on a partial failure. Case-aggregate write — stays PMO-only (see the import
  // comment above); never routes external, so it never touches `pendingPush`.
  const captureVendorInvoice = useMutation<
    ProcurementInvoiceRow,
    ProcurementError,
    Omit<CaptureVendorInvoiceInput, 'procurementId'>
  >({
    mutationFn: (input) => repositories.procurement.captureVendorInvoice({ ...input, procurementId: id }),
    onSuccess: () => {
      invalidateDetail();
      safeTrack(() => trackJobDone('PUR-5'));
    },
  });

  const captureSubcontractVendorInvoice = useMutation<
    ProcurementInvoiceRow,
    ProcurementError,
    Omit<CaptureSubcontractVendorInvoiceInput, 'procurementId'>
  >({
    mutationFn: (input) => repositories.subcontracts.captureSubcontractVendorInvoice({ ...input, procurementId: id }),
    onSuccess: () => {
      invalidateDetail();
      safeTrack(() => trackJobDone('PUR-5'));
      queryClient.invalidateQueries({ queryKey: subcontractKeys.all(orgId) });
    },
  });

  // DD-EFK-1: vendor e-Faktur facts are PMO-owned, never dispatched or marked pending-push.
  const setEfaktur = useMutation<
    void,
    ProcurementError,
    { invoiceId: string; efakturNumber: string | null; efakturDate: string | null }
  >({
    mutationFn: ({ invoiceId, efakturNumber, efakturDate }) =>
      repositories.procurement.setEfaktur(invoiceId, { efakturNumber, efakturDate }),
    onSuccess: invalidateDetail,
    // A known refusal (e.g. the bill was cancelled in ERPNext meanwhile) means this row is stale: refetch it.
    onError: (err) => {
      if (efakturRefusal(err)) invalidateDetail();
    },
  });

  // 0349: approve the billed amount when it exceeds the approved amount. A PMO case-aggregate write
  // (like `transition`), never dispatched; the server decides eligibility and separation of duties.
  const approveAmount = useMutation<void, ProcurementError, number>({
    mutationFn: (amount) => repositories.procurement.approveAmount(id, amount),
    onSuccess: invalidateDetail,
  });

  return { transition, createQuotation, createReceipt, createInvoice, captureVendorInvoice, captureSubcontractVendorInvoice, setEfaktur, approveAmount, pendingPush };
}

/**
 * One mutation instance for the approvals inbox's multi-select action. Each selected procurement
 * still calls the same repository transition as the single-row action, so the server rechecks its
 * route and separation-of-duties rules independently for every record.
 */
export function useProcurementBulkTransition() {
  const queryClient = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const realRole = useOptionalRealRole();

  return useMutation<
    void,
    ProcurementError,
    { id: string; to: ProcurementStatus; notes?: string }
  >({
    mutationFn: ({ id, to, notes }) => repositories.procurement.transition(id, to, notes),
    onSuccess: (_data, { id, to }) => {
      invalidateProcurementCase(queryClient, orgId, id, [cachedProcurementProjectId(queryClient, orgId, id)]);
      queryClient.invalidateQueries({ queryKey: ['procurements', orgId] });
      queryClient.invalidateQueries({ queryKey: ['procurement-item-eligibility', orgId, id] });
      if (to === 'Approved') safeTrack(() => trackPurchaseApproved(realRole ?? 'unknown'));
      if (to === 'Approved' || to === 'Rejected') safeTrack(() => { trackJobDone('PM-2'); trackJobDone('CF-AP-6'); trackJobDone('DIR-2'); });
      if (to === 'Rejected') safeTrack(() => trackJobDone('PM-3'));
      if (to === 'Paid') safeTrack(() => trackJobDone('AP-2'));
      if (to === 'Ordered') safeTrack(() => trackJobDone('PUR-3'));
      if (to === 'Requested') safeTrack(() => trackJobDone('ENG-3'));
    },
  });
}

const BILL_COVERS = 'bill-covers';

/** The days that one rental or fuel bill covers (daily profit). Read where the section shows, after the page has its content. */
export function useBillCovers(invoiceId: string) {
  return useOrgQuery([BILL_COVERS, invoiceId], () => repositories.procurement.billCovers(invoiceId));
}

/** The stock items that the organisation named as fuel. A caller who may not read the set-up gets an error, which means "not known". */
export function useFuelItemIds(enabled: boolean) {
  return useOrgQuery([BILL_COVERS, 'fuel-items'], () => repositories.procurement.fuelItemIds(), { enabled, staleness: 'session' });
}

/** Saves or removes the days of a bill. The daily profit of those days changes with it. */
export function useBillCoverMutations(invoiceId: string) {
  const queryClient = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const onSuccess = () => {
    void queryClient.invalidateQueries({ queryKey: ['daily-profit', orgId] });
    return queryClient.invalidateQueries({ queryKey: [BILL_COVERS, orgId, invoiceId] });
  };
  const onError = () => void queryClient.invalidateQueries({ queryKey: [BILL_COVERS, orgId, invoiceId] });
  // Without a connection a save fails at once with its own message. It does not wait to be sent later.
  return {
    save: useMutation<void, Error, Omit<BillCoverInput, 'invoiceId'>>({ mutationFn: (input) => repositories.procurement.saveBillCover({ ...input, invoiceId }), networkMode: 'always', onSuccess, onError }),
    remove: useMutation<void, Error, string>({ mutationFn: (id) => repositories.procurement.removeBillCover(id), networkMode: 'always', onSuccess, onError }),
  };
}
