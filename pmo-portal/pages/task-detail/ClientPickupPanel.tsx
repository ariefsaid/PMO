import React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusPill, type StatusVariant } from '@/src/components/blocks/StatusPill';
import { usePickupTaskRequisition } from '@/src/hooks/useClientRequisitions';
import type { ClientRequisitionStatus } from '@/src/lib/repositories/clientRequisitions';

/** #3853: the client material request a pickup task was made for, with the way to it. Any other task shows nothing; so does a read that failed. */
export const ClientPickupPanel: React.FC<{ taskId: string; workOrderId: string; asRecordSection?: boolean }> = ({ taskId, workOrderId, asRecordSection = true }) => {
  const { t } = useTranslation('workOrders');
  const { data: request } = usePickupTaskRequisition(taskId, workOrderId);
  if (!request) return null;
  const status: Record<ClientRequisitionStatus, { variant: StatusVariant; label: string }> = {
    draft: { variant: 'draft', label: t('clientMaterial.status.draft', 'Draft') },
    open: { variant: 'progress', label: t('clientMaterial.status.open', 'Open') },
    cancelled: { variant: 'neutral', label: t('clientMaterial.status.cancelled', 'Cancelled') },
  };
  const title = t('clientMaterial.taskPanel.title', 'Client material request');
  const body = <>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-medium tabular-nums">{request.number}</span>
        {request.clientReference && <span className="text-control text-muted-foreground">{t('clientMaterial.clientReference', 'Client reference {{ref}}', { ref: request.clientReference })}</span>}
        <StatusPill variant={status[request.status].variant}>{status[request.status].label}</StatusPill>
      </p>
      <p className="mt-1 text-control text-muted-foreground">{t('clientMaterial.taskPanel.note', 'Collected from the client, received at the project warehouse')}</p>
      <Link className="touch-target mt-2 inline-flex min-h-11 items-center text-control font-medium text-primary-text hover:underline" to={`/work-orders/${request.workOrderId}/material?csr=${request.id}`}>
        {t('clientMaterial.taskPanel.open', 'Open request')}<span aria-hidden="true">&nbsp;→</span>
      </Link>
  </>;
  // The side panel draws its sections as plain headings, like the proof panel.
  if (!asRecordSection) return <section aria-labelledby="task-drawer-client-request" className="space-y-2" data-testid="task-client-request">
    <h2 id="task-drawer-client-request" className="text-sm font-semibold">{title}</h2>
    {body}
  </section>;
  return <RecordSection title={title} data-testid="task-client-request">{body}</RecordSection>;
};
