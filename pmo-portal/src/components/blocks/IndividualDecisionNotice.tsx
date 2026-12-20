import { useTranslation } from 'react-i18next';

/** Explains why a decision list has no bulk decision while leaving its own actions intact. */
export function IndividualDecisionNotice({ purchase = false }: { purchase?: boolean }) {
  const { t } = useTranslation('approvalInbox');
  return <p className="px-3 py-2 text-control text-muted-foreground">{purchase
    ? t('row.bulkPurchaseUnavailable', 'Bulk purchase requests are unavailable. Request each item separately.')
    : t('row.bulkUnavailable', 'Bulk decisions are unavailable. Review each item separately.')}</p>;
}
