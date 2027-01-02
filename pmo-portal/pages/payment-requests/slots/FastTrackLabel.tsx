import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { useFastTrackBills } from '@/src/hooks/useProcurementRecords';

export interface FastTrackLabelProps {
  procurementId: string;
}

/** Marks a bill that came by the fast track. The row itself says that the tax is not confirmed yet. Host: a row of `pages/finance/PayablesPage.tsx`. Every row shares the one read of `useFastTrackBills`. */
export const FastTrackLabel: React.FC<FastTrackLabelProps> = ({ procurementId }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const fast = useFastTrackBills(usePermission()('view', 'paymentList')).data?.some((bill) => bill.procurement_id === procurementId);
  if (!fast) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      <StatusBadge tone="warning" icon={<></>}>{t('fast.label', 'Fast track')}</StatusBadge>
    </span>
  );
};
