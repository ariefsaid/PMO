import React, { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { projectOverviewFlags } from '@/src/auth/projectOverviewAccess';
import { useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { projectOverviewQuery } from '@/src/lib/projectRouteQueries';

const PendingProject = createContext<string | null>(null);

// eslint-disable-next-line react-refresh/only-export-components -- hook shares its provider query
export function useContractBatch(projectId: string, enabled: boolean) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const may = usePermission();
  const { realRole } = useEffectiveRole();
  const overviewFlags = projectOverviewFlags({ may, realRole });
  const state = overviewFlags.money ? qc.getQueryState(['project-overview-read', orgId, projectId, overviewFlags]) : undefined;
  const prefetched = state && (state.fetchStatus === 'fetching' || (state.dataUpdatedAt > 0 && Date.now() - state.dataUpdatedAt < 15_000));
  const flags = prefetched ? overviewFlags : { money: true, commitments: false, budget: false };
  return useQuery({ ...projectOverviewQuery(qc, orgId, projectId, flags), ...(prefetched ? { staleTime: 15_000 } : {}), enabled: Boolean(enabled && orgId && projectId) });
}

/** The leaf reads wait for the caller-scoped existing projection, and fall back on error. */
export const ContractBatchProvider: React.FC<{ projectId: string; enabled?: boolean; children: React.ReactNode }> = ({ projectId, enabled: selected = true, children }) => {
  const canViewMoney = useMayViewProjectMoney();
  const enabled = Boolean(selected && projectId && canViewMoney);
  const batch = useContractBatch(projectId, enabled);
  return <PendingProject.Provider value={enabled && batch.isPending ? projectId : null}>{children}</PendingProject.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components -- hook co-located with its provider; HMR-only lint concern
export const useContractBatchPending = (projectId: string) => useContext(PendingProject) === projectId;
