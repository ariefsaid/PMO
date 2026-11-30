import { useQuery } from '@tanstack/react-query';
import { materialRequestRepository as repo } from '@/src/lib/repositories/materialRequests';
import type { MaterialRequestSettings } from '@/src/lib/repositories/materialRequests';
import { useOrgId } from '@/src/hooks/useOrgId';

/** The org's one material-request settings row, read once and shared: every setting hook selects its slice from this query.
 *  The key sits under the material-request root (MATERIAL_REQUEST_QUERY_ROOT, written out here: that module imports this one),
 *  so every material-request write refreshes it. */
export function useMaterialRequestSetting<T>(pick: (s: MaterialRequestSettings) => T, enabled = true) {
  const orgId = useOrgId();
  return useQuery({ queryKey: ['material-requests', orgId, 'settings'], queryFn: () => repo.settings(), select: pick, enabled: enabled && Boolean(orgId) });
}
