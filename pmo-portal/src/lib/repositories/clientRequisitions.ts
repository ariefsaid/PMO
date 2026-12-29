/**
 * repositories/clientRequisitions.ts (#2585) — the seam over client material requisitions (ADR-0017). Standalone module
 * (the `materialRequests.ts` shape): imported directly by its consumers. Every rule is enforced by the database RPCs;
 * errors keep their Postgres code via `wrap`.
 */
import * as dal from '@/src/lib/db/clientRequisitions';
import { wrap } from './repositoryErrors';

export type {
  ClientRequisitionStatus, ClientRequisitionRow, ClientRequisitionLineInput, ClientRequisitionPickup, ClientRequisitionEvent,
  ClientRequisitionLineRow, ContractLineChoice, PickupTaskRequisition, WorkOrderClientMaterial,
} from '@/src/lib/db/clientRequisitions';

export const clientRequisitionRepository = {
  forWorkOrder: (workOrderId: string) => wrap(() => dal.getWorkOrderClientMaterial(workOrderId)),
  forPickupTask: (taskId: string, workOrderId: string) => wrap(() => dal.getPickupTaskRequisition(taskId, workOrderId)),
  searchContractLines: (input: Parameters<typeof dal.searchContractLines>[0]) => wrap(() => dal.searchContractLines(input)),
  contractLineById: (workOrderId: string, allocationId: string) => wrap(() => dal.getContractLineById(workOrderId, allocationId)),
  searchPickupStorekeepers: (input: Parameters<typeof dal.searchPickupStorekeepers>[0]) =>
    wrap(() => dal.searchPickupStorekeepers(input)),
  create: (header: { workOrderId: string; clientReference?: string | null }, lines: dal.ClientRequisitionLineInput[], clientRequestId?: string) =>
    wrap(() => dal.createClientRequisition(header, lines, clientRequestId)),
  updateDraft: (id: string, header: { clientReference?: string | null }, lines: dal.ClientRequisitionLineInput[]) =>
    wrap(() => dal.updateClientRequisitionDraft(id, header, lines)),
  send: (id: string, clientRequestId?: string) => wrap(() => dal.sendClientRequisition(id, clientRequestId)),
  cancel: (id: string, reason?: string | null) => wrap(() => dal.cancelClientRequisition(id, reason)),
  schedulePickup: (input: Parameters<typeof dal.scheduleClientPickup>[0]) => wrap(() => dal.scheduleClientPickup(input)),
  recordReservation: (lineId: string, input: Parameters<typeof dal.recordClientReservation>[1], clientRequestId?: string) =>
    wrap(() => dal.recordClientReservation(lineId, input, clientRequestId)),
  recordRelease: (lineId: string, input: { quantity: string; reason: string }, clientRequestId?: string) =>
    wrap(() => dal.recordClientRelease(lineId, input, clientRequestId)),
  recordPickup: (lineId: string, input: Parameters<typeof dal.recordClientPickup>[1], clientRequestId?: string) =>
    wrap(() => dal.recordClientPickup(lineId, input, clientRequestId)),
  attachPickupSlip: (pickupId: string, file: File, type: string) => wrap(() => dal.attachClientPickupSlip(pickupId, file, type)),
};
