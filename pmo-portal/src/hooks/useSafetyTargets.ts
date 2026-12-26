import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { safetyTargetsQuery } from '@/src/lib/routeQueries/siteReads';
import { repositories } from '@/src/lib/repositories';
import type { SafetyTargets } from '@/src/lib/safetyDay';

export function useSafetyTargets() {
  const orgId = useOrgId();
  return useQuery({ ...safetyTargetsQuery(orgId), enabled: Boolean(orgId) });
}

export function useSetSafetyTargets() {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (targets: SafetyTargets) => repositories.safetyDay.setTargets(targets),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['safety-targets', orgId] }),
  });
}
