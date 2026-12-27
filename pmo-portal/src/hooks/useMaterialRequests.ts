import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { materialRequestRepository as repo } from '@/src/lib/repositories/materialRequests';
import type {
  ChainStepInput, MaterialRequestFilter, MaterialRequestHeader, MaterialRequestLineInput, MaterialRequestPageFilter,
  MaterialRequestSettings, StepDecision,
} from '@/src/lib/repositories/materialRequests';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useEnabledOffWhenModuleOff } from '@/src/hooks/moduleGate';
import { useMaterialRequestSetting } from '@/src/hooks/useMaterialRequestSettings';
import { useInboxQueryFn } from './inboxQueryFn';
import { MATERIAL_REQUEST_QUERY_ROOT, materialRequestCountQuery, materialRequestHeadersQuery, materialRequestPagesQuery, materialRequestQuery, materialRequestWaitingQuery } from '@/src/lib/routeQueries/siteReads';
import { waitingStepsOf } from '@/src/lib/approvals/inboxMappers';
import { safeTrack, trackJobDone } from '@/src/lib/analytics';

/** Material requests (#2524) over the repository seam (ADR-0017). Keys carry org_id (tenant scope); every write refreshes the whole root. */
export { MATERIAL_REQUEST_QUERY_ROOT };


export function useMaterialRequests(filter: MaterialRequestFilter, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'list', filter], queryFn: () => repo.list(filter), enabled: enabled && Boolean(orgId) });
}

/** One numbered material-request page and exact matching count for the My work list block. */
export function useMaterialRequestPages(filter: MaterialRequestPageFilter, page = 1, enabled = true, pageSize?: number) {
  const orgId = useOrgId();
  const rows = useQuery({
    ...materialRequestPagesQuery(orgId, filter, page, pageSize),
    enabled: enabled && Boolean(orgId),
  });
  const count = useQuery({
    ...materialRequestCountQuery(orgId, filter),
    enabled: enabled && Boolean(orgId),
  });
  return { ...rows, total: count.data };
}

export function useMaterialRequest(id: string | undefined) {
  const orgId = useOrgId();
  return useQuery({ ...materialRequestQuery(orgId, id), enabled: Boolean(orgId) && Boolean(id) });
}

/** The headers of the given requests in one batched read (the approvals inbox). */
export function useMaterialRequestHeaders(ids: string[]) {
  const orgId = useOrgId();
  return useQuery({ ...materialRequestHeadersQuery(orgId, ids), enabled: Boolean(orgId) && ids.length > 0 });
}

/** FR-MRQ-017: the caller's open steps. The server already applies role, stand-in window and one-step-per-person. */
export function useWaitingForMe(enabled = true) {
  const orgId = useOrgId();
  const waiting = materialRequestWaitingQuery(orgId);
  const queryFn = useInboxQueryFn(waiting.queryFn, waitingStepsOf);
  return useQuery({ queryKey: waiting.queryKey, queryFn, enabled: enabled && Boolean(orgId) });
}

/** FR-MRQ-002: plan and already-requested figures for the lines being drafted. */
export function useLinePlans(workOrderId: string | undefined, itemIds: string[], excludeRequestId?: string | null) {
  const orgId = useOrgId();
  const key = [...itemIds].sort();
  return useQuery({
    queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'plans', workOrderId, key, excludeRequestId ?? null],
    queryFn: () => repo.linePlans(workOrderId as string, key, excludeRequestId),
    enabled: Boolean(orgId) && Boolean(workOrderId) && key.length > 0,
  });
}

/** The earlier requests behind "already requested" for one item, read only once the person opens the list. */
export function usePriorRequests(workOrderId: string | undefined, itemId: string | undefined, excludeRequestId: string | null | undefined, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'prior', workOrderId, itemId, excludeRequestId ?? null],
    queryFn: () => repo.priorRequests(workOrderId as string, itemId as string, excludeRequestId),
    enabled: enabled && Boolean(orgId) && Boolean(workOrderId) && Boolean(itemId),
  });
}

export function useApprovalChain() {
  const orgId = useOrgId();
  return useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'chain'], queryFn: () => repo.chain(), enabled: Boolean(orgId) });
}
const pickCutoff = (s: MaterialRequestSettings) => s.cutoff;
const pickDeliveryNote = (s: MaterialRequestSettings) => s.deliveryNote;
const pickUsageInstalledSource = (s: MaterialRequestSettings) => s.usageInstalledSource;
const pickMinLead = (s: MaterialRequestSettings) => s.minLeadDays;
export function useMaterialRequestMinLead() {
  return useMaterialRequestSetting(pickMinLead);
}
export function useMaterialRequestCutoff() {
  return useMaterialRequestSetting(pickCutoff);
}
export function useDeliveryNoteSettings() {
  return useEnabledOffWhenModuleOff('modulePurchasingExtras', useMaterialRequestSetting(pickDeliveryNote));
}

/** Installed-material warnings recorded on a work order, for its card. */
export function useInstalledUsageWarnings(workOrderId: string | undefined, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'installed-usage-warnings', workOrderId], queryFn: () => repo.installedUsageWarnings(workOrderId as string), enabled: enabled && Boolean(orgId) && Boolean(workOrderId) });
}
export function useUsageInstalledSource() {
  return useMaterialRequestSetting(pickUsageInstalledSource);
}
export function useStandIns() {
  const orgId = useOrgId();
  return useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'stand-ins'], queryFn: () => repo.standIns(), enabled: Boolean(orgId) });
}

/** #2598: the approval steps pinned to a person on one project. */
/** #3589: purchase lines ordering the request's items on its project (price-masked views; empty when none is visible). */
export function useRequestPurchaseLines(projectId: string | undefined, workOrderId: string | undefined, itemIds: string[]) {
  const orgId = useOrgId();
  return useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'purchase-lines', projectId, workOrderId, itemIds], queryFn: () => repo.purchaseLines(projectId as string, workOrderId as string, itemIds), enabled: Boolean(orgId) && Boolean(projectId) && Boolean(workOrderId) && itemIds.length > 0 });
}

export function useStepPins(projectId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'step-pins', projectId], queryFn: () => repo.stepPins(projectId as string), enabled: Boolean(orgId) && Boolean(projectId) });
}

/** Reads that fill long lists or plan figures; a save does not wait for them. */
const BACKGROUND_READS: ReadonlySet<string> = new Set(['list', 'pages', 'count', 'waiting', 'headers', 'plans', 'prior', 'purchase-lines', 'installed-usage-warnings']);

export function useMaterialRequestMutations() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  // A save waits for the record and settings the screen shows. The long lists and plan reads refresh on their own.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId], predicate: (q) => BACKGROUND_READS.has(String(q.queryKey[2])) });
    return qc.invalidateQueries({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId], predicate: (q) => !BACKGROUND_READS.has(String(q.queryKey[2])) });
  };
  const opts = { onSuccess: refresh };
  return {
    saveDraft: useMutation({
      mutationFn: (a: { id: string | null; header: MaterialRequestHeader; lines: MaterialRequestLineInput[]; clientRequestId?: string; openedLineIds?: readonly string[] }) =>
        repo.saveDraft(a.id, a.header, a.lines, a.clientRequestId, a.openedLineIds), ...opts,
    }),
    submit: useMutation({ mutationFn: (a: { id: string; clientRequestId?: string }) => repo.submit(a.id, a.clientRequestId), ...opts }),
    decide: useMutation({
      mutationFn: (a: { id: string; position: number; decision: StepDecision; reason?: string | null; sourceWarehouseId?: string | null }) =>
        repo.decideStep(a.id, a.position, a.decision, { reason: a.reason, sourceWarehouseId: a.sourceWarehouseId }),
      onSuccess: (_d, { decision }) => {
        // CF-AP-1 approve, CF-AP-2 return, PM-3 return or reject: the decision saved.
        safeTrack(() => {
          if (decision === 'approve') trackJobDone('CF-AP-1');
          if (decision === 'return') trackJobDone('CF-AP-2');
          if (decision === 'return' || decision === 'reject') trackJobDone('PM-3');
        });
        return refresh();
      },
    }),
    cancel: useMutation({ mutationFn: (a: { id: string; reason?: string | null }) => repo.cancel(a.id, a.reason), ...opts }),
    retryTransfer: useMutation({ mutationFn: (a: { id: string; sourceWarehouseId: string }) => repo.retryTransfer(a.id, a.sourceWarehouseId), ...opts }),
    setManifestNumber: useMutation({ mutationFn: (a: { id: string; manifest: string }) => repo.setManifestNumber(a.id, a.manifest), ...opts }),
    setChain: useMutation({ mutationFn: ({ steps, openedStepIds }: { steps: ChainStepInput[]; openedStepIds?: readonly string[] }) => repo.setChain(steps, openedStepIds), ...opts }),
    setCutoff: useMutation({ mutationFn: (c: string | null) => repo.setCutoff(c), ...opts }),
    setMinLead: useMutation({ mutationFn: (d: number) => repo.setMinLead(d), ...opts }),
    setDeliveryNoteSettings: useMutation({
      mutationFn: (a: { enabled: boolean; signatureBlocks: string[] }) => repo.setDeliveryNoteSettings(a.enabled, a.signatureBlocks),
      ...opts,
    }),
    setUsageThresholds: useMutation({ mutationFn: (th: { pct1: number | null; pct2: number | null }) => repo.setUsageThresholds(th), ...opts }),
    setStandIn: useMutation({ mutationFn: (s: { delegatorId: string; standInId: string; startsOn: string; endsOn: string }) => repo.setStandIn(s), ...opts }),
    setStepPin: useMutation({ mutationFn: (a: { projectId: string; position: number; approverId: string | null }) => repo.setStepPin(a.projectId, a.position, a.approverId), ...opts }),
    revokeStandIn: useMutation({ mutationFn: (id: string) => repo.revokeStandIn(id), ...opts }),
  };
}
