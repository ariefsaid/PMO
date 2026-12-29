import React from 'react';
import { lazyWithPreload } from '@/src/lib/lazyWithPreload';
import { useTranslation } from 'react-i18next';
import { Drawer } from '@/src/components/templates/Drawer';
import { ListState } from '@/src/components/blocks/ListState';

const WorkOrderHistory = lazyWithPreload(() => import('@/src/components/history/RecordHistory').then((module) => ({ default: module.RecordHistory })));

/** The work order history drawer, kept outside the detail page so *Detail.tsx stays Drawer-free (AC-PJ-DG-001). */
export const WorkOrderHistoryDrawer: React.FC<{
  workOrderId: string;
  hideAmounts: boolean;
  onClose: () => void;
}> = ({ workOrderId, hideAmounts, onClose }) => {
  const { t } = useTranslation('workOrders');
  return (
    <Drawer open title={t('history.title', 'History')} onClose={onClose}>
      <React.Suspense fallback={<ListState variant="loading" />}>
        <WorkOrderHistory entityType="work_order" entityId={workOrderId} activity hideAmounts={hideAmounts} />
      </React.Suspense>
    </Drawer>
  );
};
