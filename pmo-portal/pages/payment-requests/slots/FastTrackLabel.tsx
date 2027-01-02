import React from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { StatusBadge } from '@/src/components/blocks/StatusBadge';
import { useFastTrackBills } from '@/src/hooks/useProcurementRecords';

export interface FastTrackLabelProps {
  procurementId: string;
}

/** Marks a bill that came by the fast track, on a row of `pages/finance/PayablesPage.tsx`. The row itself says that the amount is an estimate. Every row shares the one read of `useFastTrackBills`. */
export const FastTrackLabel: React.FC<FastTrackLabelProps> = ({ procurementId }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const bills = useFastTrackBills(usePermission()('view', 'paymentList')).data;
  if (!bills?.some((bill) => bill.procurement_id === procurementId)) return null;
  return <span className="mt-1 flex"><StatusBadge tone="warning">{t('fast.label', 'Fast track')}</StatusBadge></span>;
};
