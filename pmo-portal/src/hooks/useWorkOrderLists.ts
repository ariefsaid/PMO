import { createContext, useContext } from 'react';
import { workOrderListRepository, type WorkOrderListEntry, type WorkOrderListKind, type WorkOrderTypeEntry } from '@/src/lib/repositories/workOrderLists';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

export const WORK_ORDER_LISTS_KEY = 'work-order-lists';

/** The organisation's area or group entries (live and archived), #2668. */
export function useWorkOrderListEntries(kind: WorkOrderListKind, enabled = true) {
  return useOrgQuery([WORK_ORDER_LISTS_KEY, kind], () => workOrderListRepository.list(kind), { enabled, staleness: 'live' });
}

/** #3952: the organisation's work order types (live and archived). */
export function useWorkOrderTypeEntries(enabled = true) {
  return useOrgQuery([WORK_ORDER_LISTS_KEY, 'type'], () => workOrderListRepository.types(), { enabled, staleness: 'live' });
}

export interface WorkOrderLists {
  areas: WorkOrderListEntry[];
  groups: WorkOrderListEntry[];
  liveAreas: WorkOrderListEntry[];
  liveGroups: WorkOrderListEntry[];
  /** FR-WAG-005..007: at least one live area or group. While false every area/group surface stays out of the way. */
  hasLists: boolean;
  /** #3952: the type list. Left out by a caller that has none. The type picker shows only while a live type exists. */
  types?: WorkOrderTypeEntry[];
  liveTypes?: WorkOrderTypeEntry[];
}

export const EMPTY_WORK_ORDER_LISTS: WorkOrderLists = { areas: [], groups: [], liveAreas: [], liveGroups: [], hasLists: false };
export const WorkOrderListsContext = createContext<WorkOrderLists>(EMPTY_WORK_ORDER_LISTS);

/** Reads the lists the nearest provider loaded; empty (no lists) outside one or while loading. */
export const useWorkOrderLists = (): WorkOrderLists => useContext(WorkOrderListsContext);

