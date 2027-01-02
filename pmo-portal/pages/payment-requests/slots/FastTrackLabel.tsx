import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { useFastTrackBills } from '@/src/hooks/useProcurementRecords';

export interface FastTrackLabelProps {
  procurementId: string;
}

/** Marks a bill that came by the fast track, with its tax not confirmed yet. Host: a row of `pages/finance/PayablesPage.tsx`. Every row shares the one read of `useFastTrackBills`. */
export const FastTrackLabel: React.FC<FastTrackLabelProps> = ({ procurementId }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const bills = useFastTrackBills(usePermission()('view', 'paymentList')).data?.filter((bill) => bill.procurement_id === procurementId) ?? [];
  if (bills.length === 0) return null;
  return (
    <span className="mt-1 flex flex-wrap gap-1">
      <StatusBadge tone="warning">{t('fast.label', 'Fast track')}</StatusBadge>
      {bills.some((bill) => !bill.tax_confirmed) && <StatusBadge>{t('amounts.estimated', 'Estimated')}</StatusBadge>}
    </span>
  );
};
