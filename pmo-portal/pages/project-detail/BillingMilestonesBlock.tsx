import React from 'react';
import { useMayViewProjectMoney } from '@/src/hooks/useProjectMoneyScope';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ListState } from '@/src/components/blocks/ListState';
import { Block } from './ProjectBlocks';
import { useProjectWorkOrders } from '@/src/hooks/useWorkOrders';
import { useHeldFailure } from '@/src/lib/ui/useHeldFailure';


/** The overview count links to the SPKs that can carry billing milestones. */
export const BillingMilestonesBlock: React.FC<{ projectId: string; empty?: 'panel' | 'none' | 'line' }> = ({ projectId, empty = 'panel' }) => {
  const { t } = useTranslation('project');
  const orders = useProjectWorkOrders(projectId);
  const hold = useHeldFailure(orders.isError, orders.isPending, { identity: projectId, fetching: orders.isFetching });
  const mayViewMoney = useMayViewProjectMoney();
  if (!mayViewMoney || empty === 'none') return null;

  const href = `/projects/${encodeURIComponent(projectId)}/orders`;
  const rows = (orders.data ?? []).filter((order) => order.status !== 'Cancelled');
  const countLink = (count: number) => (
    <Link to={`${href}?status=active`} className="font-medium text-primary-text hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-ring">
      {t('projectDetail.billingMilestones.count', '{{count}} billing milestones', { count })}
    </Link>
  );

  if (empty === 'line') {
    if (hold.pending || hold.failed) return null;
    return <p className="text-sm text-muted-foreground">{countLink(rows.length)}</p>;
  }

  const title = t('projectDetail.billingMilestones.title', 'Billing milestones');
  if (hold.pending) return <Block id="pd-billing-milestones" title={title}><ListState variant="loading" rows={1} section={title} holdClass="min-h-12" /></Block>;
  if (hold.failed) {
    return <Block id="pd-billing-milestones" title={title}><ListState variant="error" section={title} holdClass="min-h-12" retrying={hold.retrying} onRetry={() => void orders.refetch()} /></Block>;
  }
  if (rows.length === 0) {
    return <Block id="pd-billing-milestones" title={title}>
      <Link to={href} className="text-sm font-medium text-primary-text hover:underline">{t('projectDetail.billingMilestones.openSpks', 'Open SPKs')}</Link>
    </Block>;
  }
  return <Block id="pd-billing-milestones" title={title}>{countLink(rows.length)}</Block>;
};

export default BillingMilestonesBlock;
