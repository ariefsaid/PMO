import React, { useMemo } from 'react';
import { WorkOrderListsContext, useWorkOrderListEntries, useWorkOrderTypeEntries, type WorkOrderLists } from '@/src/hooks/useWorkOrderLists';

const LoadedProvider: React.FC<{ children: React.ReactNode; enabled: boolean }> = ({ children, enabled }) => {
  const areaQuery = useWorkOrderListEntries('area', enabled);
  const groupQuery = useWorkOrderListEntries('group', enabled);
  const typeQuery = useWorkOrderTypeEntries(enabled);
  const value = useMemo<WorkOrderLists>(() => {
    const areas = areaQuery.data ?? [];
    const groups = groupQuery.data ?? [];
    const liveAreas = areas.filter((e) => !e.archived_at);
    const liveGroups = groups.filter((e) => !e.archived_at);
    const types = typeQuery.data ?? [];
    const liveTypes = types.filter((e) => !e.archived_at);
    return { areas, groups, liveAreas, liveGroups, hasLists: liveAreas.length > 0 || liveGroups.length > 0, types, liveTypes };
  }, [areaQuery.data, groupQuery.data, typeQuery.data]);
  return <WorkOrderListsContext.Provider value={value}>{children}</WorkOrderListsContext.Provider>;
};

/**
 * #2668: loads the organisation's lists for everything below it. While the read runs it provides the empty value, so a
 * screen renders exactly as it did before the lists existed.
 */
export const WorkOrderListsProvider: React.FC<{ children: React.ReactNode; enabled?: boolean }> = ({ children, enabled = true }) => (
  <LoadedProvider enabled={enabled}>{children}</LoadedProvider>
);
