/**
 * repositories/materialRequests.ts (#2524) — the seam over material requests (ADR-0017). Standalone module (the
 * `workOrderCosts.ts` shape): imported directly by its consumers. Every rule is enforced by the database RPCs;
 * errors keep their Postgres code via `wrap`, and `materialRequestRefusal` turns the message into a stable key.
 */
import * as dal from '@/src/lib/db/materialRequests';
import { wrap } from './repositoryErrors';

export type {
  MaterialRequestStatus, StepStatus, StepDecision, MaterialRequestHeader, MaterialRequestLineInput, MaterialRequestRow, MaterialRequestHeaderRow, MaterialRequestListRow,
  MaterialRequestLine, MaterialRequestStep, MaterialRequestEvent, MaterialRequestDetail, WaitingStep, ChainStep,
  ChainStepInput, StandIn, StepPin, LinePlan, PlanSource, UsageThresholds, UsageWarning, MaterialRequestFilter, MaterialRequestPageFilter,
  MaterialRequestRefusal, DraftLineError,
  DeliveryNoteSettings, PriorRequestLine, RequestPurchaseLine, MaterialRequestSettings,
} from '@/src/lib/db/materialRequests';
export { hasNoPlan, linePlanStatus, lineUsageWarning, parseUsageThresholds, draftLineErrors, materialRequestRefusal, MATERIAL_REQUEST_PAGE_SIZE, DEFAULT_DELIVERY_NOTE_SIGNATURE_BLOCKS } from '@/src/lib/db/materialRequests';

export const materialRequestRepository = {
  list: (f: dal.MaterialRequestFilter) => wrap(() => dal.listMaterialRequests(f)),
  page: (f: dal.MaterialRequestPageFilter, page?: number, pageSize?: number) => wrap(() => pageSize ? dal.listMaterialRequestPage(f, page, pageSize) : dal.listMaterialRequestPage(f, page)),
  count: (f: dal.MaterialRequestPageFilter) => wrap(() => dal.countMaterialRequests(f)),
  listAll: (f: dal.MaterialRequestPageFilter) => wrap(() => dal.listAllMaterialRequests(f)),
  get: (id: string) => wrap(() => dal.getMaterialRequest(id)),
  headers: (ids: string[]) => wrap(() => dal.listMaterialRequestHeaders(ids)),
  waitingForMe: () => wrap(() => dal.listWaitingForMe()),
  linePlans: (workOrderId: string, itemIds: string[], excludeRequestId?: string | null) =>
    wrap(() => dal.getLinePlans(workOrderId, itemIds, excludeRequestId)),
  priorRequests: (workOrderId: string, itemId: string, excludeRequestId?: string | null) =>
    wrap(() => dal.listPriorRequestLines(workOrderId, itemId, excludeRequestId)),
  saveDraft: (id: string | null, header: dal.MaterialRequestHeader, lines: dal.MaterialRequestLineInput[], clientRequestId?: string, openedLineIds?: readonly string[]) =>
    wrap(() => dal.saveMaterialRequestDraft(id, header, lines, clientRequestId, openedLineIds)),
  submit: (id: string, clientRequestId?: string) => wrap(() => dal.submitMaterialRequest(id, clientRequestId)),
  decideStep: (id: string, stepPosition: number, decision: dal.StepDecision, opts?: { reason?: string | null; sourceWarehouseId?: string | null }) =>
    wrap(() => dal.decideMaterialRequestStep(id, stepPosition, decision, opts)),
  cancel: (id: string, reason?: string | null) => wrap(() => dal.cancelMaterialRequest(id, reason)),
  retryTransfer: (id: string, sourceWarehouseId: string) => wrap(() => dal.retryMaterialRequestTransfer(id, sourceWarehouseId)),
  setManifestNumber: (id: string, manifest: string) => wrap(() => dal.setMaterialRequestManifestNumber(id, manifest)),
  purchaseLines: (projectId: string, workOrderId: string, itemIds: string[]) => wrap(() => dal.listRequestPurchaseLines(projectId, workOrderId, itemIds)),
  chain: () => wrap(() => dal.listApprovalChain()),
  setChain: (steps: dal.ChainStepInput[], openedStepIds?: readonly string[]) => wrap(() => dal.setApprovalChain(steps, openedStepIds)),
  settings: () => wrap(() => dal.getMaterialRequestSettings()),
  cutoff: () => wrap(() => dal.getMaterialRequestCutoff()),
  setCutoff: (cutoff: string | null) => wrap(() => dal.setMaterialRequestCutoff(cutoff)),
  setMinLead: (days: number) => wrap(() => dal.setMaterialRequestMinLead(days)),
  deliveryNoteSettings: () => wrap(() => dal.getDeliveryNoteSettings()),
  setDeliveryNoteSettings: (enabled: boolean, signatureBlocks: string[]) => wrap(() => dal.setDeliveryNoteSettings(enabled, signatureBlocks)),
  usageThresholds: () => wrap(() => dal.getUsageThresholds()),
  setUsageThresholds: (th: dal.UsageThresholds) => wrap(() => dal.setUsageThresholds(th)),
  usageInstalledSource: () => wrap(() => dal.getUsageInstalledSource()),
  setUsageInstalledSource: (s: dal.UsageInstalledSource) => wrap(() => dal.setUsageInstalledSource(s)),
  installedUsageWarnings: (workOrderId: string) => wrap(() => dal.listInstalledUsageWarnings(workOrderId)),
  approverInbox: () => wrap(() => dal.getApproverInboxSetting()),
  setApproverInbox: (on: boolean) => wrap(() => dal.setApproverInboxSetting(on)),
  standIns: () => wrap(() => dal.listStandIns()),
  setStandIn: (s: { delegatorId: string; standInId: string; startsOn: string; endsOn: string }) => wrap(() => dal.setStandIn(s)),
  stepPins: (projectId: string) => wrap(() => dal.listStepPins(projectId)),
  setStepPin: (projectId: string, position: number, approverId: string | null) => wrap(() => dal.setStepPin(projectId, position, approverId)),
  revokeStandIn: (id: string) => wrap(() => dal.revokeStandIn(id)),
};
