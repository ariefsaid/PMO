import React, { createContext, useContext } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { projectOverviewQuery } from '@/src/lib/projectRouteQueries';

const PendingProject = createContext<string | null>(null);

/** The leaf reads wait for the caller-scoped existing projection, and fall back on error. */
export const ContractBatchProvider: React.FC<{ projectId: string; enabled?: boolean; children: React.ReactNode }> = ({ projectId, enabled: selected = true, children }) => {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const canViewMoney = useMayViewProjectMoney();
  const enabled = Boolean(selected && orgId && projectId && canViewMoney);
  const batch = useQuery({ ...projectOverviewQuery(qc, orgId, projectId, { money: true, commitments: false, budget: false }), enabled });
  return <PendingProject.Provider value={enabled && batch.isPending ? projectId : null}>{children}</PendingProject.Provider>;
};

// eslint-disable-next-line react-refresh/only-export-components -- hook co-located with its provider; HMR-only lint concern
export const useContractBatchPending = (projectId: string) => useContext(PendingProject) === projectId;
