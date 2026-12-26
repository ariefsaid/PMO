import { useQuery } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { billingBoardQuery } from '@/src/lib/routeQueries/financeReads';

/** The billing board rows (#2681). Key carries org_id; `projectId` null = every project the viewer can see. */
export function useBillingBoard(projectId: string | null, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ ...billingBoardQuery(orgId, projectId), enabled: enabled && Boolean(orgId) });
}
