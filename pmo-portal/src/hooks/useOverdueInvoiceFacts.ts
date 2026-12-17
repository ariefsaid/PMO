import { useQuery } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import type { OverdueInvoiceFact } from '@/src/lib/db/revenue';
import { MONEY_QUERY_OPTIONS } from '@/src/lib/queryPolicies';

/** Dashboard: open client invoices, narrow columns. Same `salesInvoices` key prefix, so every revenue mutation refreshes it. */
export function useOverdueInvoiceFacts(enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery<OverdueInvoiceFact[]>({
    queryKey: ['salesInvoices', orgId, 'overdue-facts'],
    queryFn: () => repositories.revenue.listOverdueInvoiceFacts(),
    enabled: enabled && Boolean(orgId),
    ...MONEY_QUERY_OPTIONS,
  });
}
