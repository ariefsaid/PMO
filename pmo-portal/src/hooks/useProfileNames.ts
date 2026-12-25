import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { profileNamesRepository } from '@/src/lib/repositories/profileNames';

/** One org-scoped name lookup shared by screens that do not need profile details. */
export function useProfileNames(enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['org-profiles', orgId, 'names'],
    queryFn: () => profileNamesRepository.list(),
    enabled: enabled && Boolean(orgId),
    staleTime: 5 * 60_000,
  });
}

/** The names for the listed ids only, for a screen that names the few people on its page (#3757). */
export function useProfileNamesByIds(ids: readonly string[]) {
  const orgId = useAuth().currentUser?.org_id;
  const sorted = [...new Set(ids)].sort();
  return useQuery({
    queryKey: ['org-profiles', orgId, 'names', 'by-ids', sorted.join(',')],
    queryFn: () => profileNamesRepository.byIds(sorted),
    enabled: sorted.length > 0 && Boolean(orgId),
    staleTime: 5 * 60_000,
  });
}
