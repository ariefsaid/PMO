import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';

/** Whether the organisation reads its ledger from the ERP. One key for every reader, so a screen that asks twice reads it once. */
export function useOrgReadsErpLedger(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery<boolean>({
    queryKey: ['org-reads-erp-ledger', orgId],
    queryFn: () => repositories.revenue.getOrgReadsErpLedger(),
    enabled: Boolean(orgId) && enabled,
  });
}
