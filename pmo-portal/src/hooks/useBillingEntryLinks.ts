import { repositories } from '@/src/lib/repositories';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

/** Whether the Billing board and Billing plan links have anything behind them: one cheap read both links share. */
export function useBillingEntryLinks(enabled = true) {
  return useOrgQuery(['billing-entry-links'], () => repositories.billingStages.readEntryLinks(), { enabled });
}
