import { useMaterialRequestSetting } from '@/src/hooks/useMaterialRequestSettings';
import type { MaterialRequestSettings, UsageThresholds } from '@/src/lib/repositories/materialRequests';

const pick = (s: MaterialRequestSettings) => s.usageThresholds;

/**
 * The organisation's two usage thresholds, from the shared material-request settings read. Request entry remains advisory;
 * settings editors also read the load state.
 */
export function useUsageThresholds(): { thresholds: UsageThresholds | null; isPending: boolean; isError: boolean; reload: () => void } {
  const q = useMaterialRequestSetting(pick);
  // A retry after a failed read shows as loading again, not as the old error (the editor's retry state).
  const retrying = q.isError && q.isFetching;
  return { thresholds: q.data ?? null, isPending: q.isPending || retrying, isError: q.isError && !retrying, reload: () => void q.refetch() };
}
