/** The open tasks of one work order (#2531, FR-TWOP-003): assignee and due date. Exported for the work-order page. */
import { ListState } from '@/src/components/blocks/ListState';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';
import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import { useContractOrderReads } from '@/src/components/contract/ContractOrderReads';

export const WorkOrderOpenTasks: React.FC<{ projectId: string; workOrderId: string }> = ({ projectId, workOrderId }) => {
  const { t } = useTranslation('tasks');
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const shared = useContractOrderReads();
  const individual = useQuery({
    queryKey: ['tasks', orgId, 'work-order', workOrderId],
    queryFn: ({ signal }: { signal: AbortSignal }) => repositories.task.listOpenByWorkOrder(workOrderId, signal),
    enabled: !shared && Boolean(orgId) && Boolean(workOrderId),
  });
  const query = shared?.tasks ?? individual;
  const hold = useHeldFailure(query.isError, query.isPending, { identity: workOrderId });
  const data = shared ? shared.tasks.data?.filter((task) => task.work_order_id === workOrderId) : individual.data;
  if (hold.pending) return <p className="text-sm text-muted-foreground">{t('workOrderTasks.loading')}</p>;
  if (hold.failed) return <ListState variant="error" quiet title={t('workOrderTasks.loadFailed')} retrying={hold.retrying} onRetry={() => void query.refetch()} />;
  const count = data?.length ?? 0;
  const tasksHref = `/projects/${encodeURIComponent(projectId)}/tasks?wo=${encodeURIComponent(workOrderId)}`;
  return (
    <Link to={tasksHref} className="text-sm font-medium text-primary-text hover:underline">
      {t('workOrderTasks.count', 'Open tasks · {{count}}', { count })}
    </Link>
  );
};
