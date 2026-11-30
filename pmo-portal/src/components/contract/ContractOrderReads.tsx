import React, { createContext, useContext, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { contractOrderReads } from '@/src/lib/repositories/contractOrderReads';

function useReads(orderIds: string[]) {
  const orgId = useAuth().currentUser?.org_id;
  const ids = useMemo(() => [...new Set(orderIds)].sort(), [orderIds]);
  const enabled = Boolean(orgId && ids.length);
  const tasks = useQuery({ queryKey: ['tasks', orgId, 'work-order', 'contract-orders', ids], queryFn: () => contractOrderReads.tasks(ids), enabled });
  const alerts = useQuery({ queryKey: ['material-requests', orgId, 'contract-order-alerts', ids], queryFn: () => contractOrderReads.alerts(ids), enabled });
  const variations = useQuery({ queryKey: ['subcontract', orgId, 'work-order-variations', ids], queryFn: () => contractOrderReads.variations(ids), enabled });
  return { tasks, alerts, variations };
}
const Context = createContext<ReturnType<typeof useReads> | null>(null);
// eslint-disable-next-line react-refresh/only-export-components
export const useContractOrderReads = () => useContext(Context);
export const ContractOrderReadsProvider: React.FC<{ orderIds: string[]; children: React.ReactNode }> = ({ orderIds, children }) => {
  const reads = useReads(orderIds);
  return <Context.Provider value={reads}>{children}</Context.Provider>;
};
