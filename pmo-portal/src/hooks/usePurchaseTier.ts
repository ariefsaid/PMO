import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { spendApprovalSettingsRepository } from '@/src/lib/repositories/spendApprovalSettings';
import type { SpendApproverRow } from '@/src/lib/db/spendApprovers';

const FRESH_MS = 5 * 60_000;

/**
 * #2058: whether approval goes by amount tier, and the lists the tiers sit in. Both reads start together and need nothing but
 * the organisation, so a purchase page can start them beside its record. The keys are those of the approvers' settings page,
 * so a change there refreshes this too.
 */
export function usePurchaseTierReads(enabled = true): { tiersOn: boolean; approvers: SpendApproverRow[]; pending: boolean; error: boolean; refetch: () => void } {
  const orgId = useAuth().currentUser?.org_id;
  const on = enabled && Boolean(orgId);
  const tiers = useQuery({ queryKey: ['spend-approval-tiers', orgId], queryFn: () => spendApprovalSettingsRepository.getTiersEnabled(), enabled: on, staleTime: FRESH_MS });
  const lists = useQuery({ queryKey: ['spend-approvers', orgId], queryFn: () => repositories.orgSettings.listSpendApprovers(), enabled: on, staleTime: FRESH_MS });
  const tiersOn = tiers.data === true;
  return {
    tiersOn,
    approvers: lists.data ?? [],
    // With tiers off the lists say nothing the strip shows, so it neither waits for them nor fails with them.
    pending: on && (tiers.isPending || (tiersOn && lists.isPending)),
    error: tiers.isError || (tiersOn && lists.isError),
    refetch: () => { void tiers.refetch(); void lists.refetch(); },
  };
}
