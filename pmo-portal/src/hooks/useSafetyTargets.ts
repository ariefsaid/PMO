import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { repositories } from '@/src/lib/repositories';
import type { SafetyTargets } from '@/src/lib/safetyDay';

export function useSafetyTargets() {
  return useOrgQuery(['safety-targets'], () => repositories.safetyDay.getTargets(), { staleness: 'session' });
}

export function useSetSafetyTargets() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (targets: SafetyTargets) => repositories.safetyDay.setTargets(targets),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['safety-targets', orgId] }),
  });
}
