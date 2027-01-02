import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { dailyProfitSetupRepository } from '@/src/lib/repositories/dailyProfitSetup';

const setupKey = (orgId: string | undefined) => ['daily-profit', orgId, 'setup'] as const;

/** The settings behind the cost group and fuel price cards. */
export function useDailyProfitSetup(enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: setupKey(orgId), queryFn: () => dailyProfitSetupRepository.setup(), enabled: Boolean(orgId) && enabled });
}

/** A saved setting changes the cost of past days too, so every daily profit read of the organisation is asked again. */
export function useDailyProfitSetupMutations(opts: { deferInvalidate?: boolean } = {}) {
  const orgId = useOrgId();
  const qc = useQueryClient();
  const onSuccess = () => {
    if (opts.deferInvalidate) return;
    return qc.invalidateQueries({ queryKey: ['daily-profit', orgId] });
  };
  /** A refusal can mean that another person changed the settings. */
  const onError = () => {
    if (opts.deferInvalidate) return;
    void qc.invalidateQueries({ queryKey: setupKey(orgId) });
  };
  // Without a connection a save fails at once with its own message. It does not wait to be sent later.
  return {
    saveSettings: useMutation({ mutationFn: dailyProfitSetupRepository.saveSettings, networkMode: 'always', onSuccess, onError }),
    saveGroup: useMutation({ mutationFn: dailyProfitSetupRepository.saveGroup, networkMode: 'always', onSuccess, onError }),
    saveFuelPrice: useMutation({ mutationFn: dailyProfitSetupRepository.saveFuelPrice, networkMode: 'always', onSuccess, onError }),
    archiveFuelPrice: useMutation({ mutationFn: dailyProfitSetupRepository.archiveFuelPrice, networkMode: 'always', onSuccess, onError }),
  };
}

/** The one refresh after a run of saves whose mutations deferred theirs (`deferInvalidate`). */
export function useInvalidateDailyProfit() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['daily-profit', orgId] });
}
