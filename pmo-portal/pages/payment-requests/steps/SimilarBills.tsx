import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { formatDay } from '@/src/lib/format';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { exactMoney, STEP_NOTICE } from './stepModel';

/** One notice for each bill or request that looks like this one and has no number. It never stops a decision. */
export const SimilarBills: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const narrow = useIsNarrow();
  return <>{detail.similar_bills.map((bill) => {
    const href = bill.kind === 'request' ? `/payment-requests/${bill.id}` : bill.procurement_id ? `/procurement/${bill.procurement_id}` : null;
    const facts = [bill.supplier_name, bill.invoice_date && formatDay(bill.invoice_date), bill.amount !== null && exactMoney(bill.amount, bill.currency ?? detail.request.currency)].filter(Boolean).join(', ');
    return (
      <StatusNotice key={`${bill.kind}-${bill.id}`} {...STEP_NOTICE.warning} icon={<Icon name="alert" aria-hidden />} title={t('similar.title', 'Similar invoice without a number')}>
        {facts}. {href && <><Link to={href} className="font-medium text-primary-text hover:underline max-sm:flex max-sm:min-h-11 max-sm:items-center">{bill.kind === 'request' ? t('similar.openRequest', 'View request') : t('similar.openBill', 'View invoice')}</Link>{!narrow && '. '}</>}
        {!narrow && t('similar.decide', 'You decide: go on or return.')}
      </StatusNotice>
    );
  })}</>;
};
