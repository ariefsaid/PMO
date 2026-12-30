/** repositories/workOrderLists.ts (#2668) — the seam over the organisation's work-order area and group lists. */
import {
  listWorkOrderListEntries, createWorkOrderListEntry, updateWorkOrderListEntry, archiveWorkOrderListEntry,
  listBoqItemAreaRates, setBoqItemAreaRate, listWorkOrderScopeRates, type BoqAreaRate, type ScopeLineRates,
  type WorkOrderListKind, type WorkOrderListInput, type WorkOrderListEntry,
} from '@/src/lib/db/workOrderLists';
import { listListItems, type DsrListAdminOption } from '@/src/lib/db/dailySiteReports';
import { wrap } from './repositoryErrors';

export type { DsrListAdminOption as WorkOrderTypeEntry, WorkOrderListKind, WorkOrderListInput, WorkOrderListEntry, BoqAreaRate, ScopeLineRates };
export { LIST_CODE_MAX, LIST_NAME_MAX, LIST_DESCRIPTION_MAX } from '@/src/lib/db/workOrderLists';

export const workOrderListRepository = {
  /** #3952: the work order types, live and archived (a work order may still name an archived one). */
  types: () => wrap(() => listListItems('work-order-type')),
  list: (kind: WorkOrderListKind) => wrap(() => listWorkOrderListEntries(kind)),
  create: (kind: WorkOrderListKind, input: WorkOrderListInput) => wrap(() => createWorkOrderListEntry(kind, input)),
  update: (kind: WorkOrderListKind, id: string, input: WorkOrderListInput) => wrap(() => updateWorkOrderListEntry(kind, id, input)),
  archive: (kind: WorkOrderListKind, id: string) => wrap(() => archiveWorkOrderListEntry(kind, id)),
  areaRates: (boqItemId: string) => wrap(() => listBoqItemAreaRates(boqItemId)),
  scopeRates: (workOrderId: string) => wrap(() => listWorkOrderScopeRates(workOrderId)),
  setAreaRate: (boqItemId: string, areaId: string, rate: string | null) => wrap(() => setBoqItemAreaRate(boqItemId, areaId, rate)),
};
