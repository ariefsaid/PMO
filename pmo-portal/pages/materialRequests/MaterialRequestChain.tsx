import React from 'react';
import { useTranslation } from 'react-i18next';
import { ApprovalChainStrip } from '@/src/components/blocks/ApprovalChainStrip';
import { useMaterialRequest, useStepPins } from '@/src/hooks/useMaterialRequests';
import { useBuiltInRoleName } from '@/src/hooks/useOrgRoleNames';
import { materialRequestChain } from '@/src/lib/approvals/approvalChain';
import type { MaterialRequestDetail, StepPin } from '@/src/lib/repositories/materialRequests';
import { useLabels, useUserNames } from './useMaterialRequestText';

/** #2058: the approval chain of a material request the page already holds. */
export const MaterialRequestChain: React.FC<{
  request: Pick<MaterialRequestDetail, 'status' | 'round' | 'submittedAt' | 'steps'>;
  pins: readonly StepPin[] | undefined;
  className?: string;
}> = ({ request, pins, className }) => {
  const { t } = useTranslation('approvalInbox');
  const name = useUserNames();
  const labels = useLabels();
  const roleName = useBuiltInRoleName();
  return <ApprovalChainStrip className={className} chain={materialRequestChain(request, {
    name, t,
    roleOf: (step) => (step.jobRole ? roleName(step.jobRole) : labels.role[step.role] ?? step.role),
    pinnedAt: (position) => pins?.find((pin) => pin.position === position)?.approverId,
  })} />;
};

/** The same strip in the queue, which holds only the step that waits: it reads the request by the id the row already has. */
export const QueuedMaterialRequestChain: React.FC<{ requestId: string; projectId: string | undefined }> = ({ requestId, projectId }) => {
  const request = useMaterialRequest(requestId);
  const pins = useStepPins(projectId);
  if (request.isPending) return <ApprovalChainStrip chain={null} state="loading" />;
  if (request.isError || !request.data) return <ApprovalChainStrip chain={null} state="error" onRetry={() => void request.refetch()} />;
  return <MaterialRequestChain request={request.data} pins={pins.data} />;
};
