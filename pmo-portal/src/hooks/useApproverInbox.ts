import { useMutation, useQueryClient } from '@tanstack/react-query';
import { materialRequestRepository as repo } from '@/src/lib/repositories/materialRequests';
import { useOrgId } from '@/src/hooks/useOrgId';
import { MATERIAL_REQUEST_QUERY_ROOT } from '@/src/hooks/useMaterialRequests';
import { useMaterialRequestSetting } from '@/src/hooks/useMaterialRequestSettings';
import type { MaterialRequestSettings } from '@/src/lib/repositories/materialRequests';

const pickApproverInbox = (s: MaterialRequestSettings) => s.approverInbox;

/**
 * #2685 FR-MRI-001/009: the organisation's "material request approvals appear in the approvals inbox" setting.
 * `enabled` gates the read so a screen that cannot use the feature never asks (default-off: no extra request).
 */
export function useApproverInboxSetting(enabled = true) {
  return useMaterialRequestSetting(pickApproverInbox, enabled);
}

export function useSetApproverInbox() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  return useMutation({
    mutationFn: (on: boolean) => repo.setApproverInbox(on),
    onSuccess: () => qc.invalidateQueries({ queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId] }),
  });
}
