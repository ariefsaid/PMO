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
