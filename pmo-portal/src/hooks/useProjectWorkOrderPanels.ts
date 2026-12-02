import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { projectWorkOrderPanelsQuery, type ProjectPanelFlags } from '@/src/lib/projectWorkOrderPanels';

/**
 * #3249: starts the project's money-panel read (one request) when the panels' section comes near, and seeds the keys
 * the individual panels read. The panels render once it settles; if it fails they render their own reads.
 */
export function useProjectWorkOrderPanels(projectId: string, flags: ProjectPanelFlags) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  return useQuery(projectWorkOrderPanelsQuery(qc, orgId, projectId, flags));
}
