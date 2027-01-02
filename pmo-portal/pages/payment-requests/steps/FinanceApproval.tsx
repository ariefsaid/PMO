import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { cn } from '@/src/components/shadcn/cn';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { MatchLines } from './MatchLines';
import { PayAmounts } from './PayAmounts';
import { SimilarBills } from './SimilarBills';
import { heldStep, STEP_NOTICE } from './stepModel';

export interface FinanceApprovalProps {
  detail: PaymentRequestDetail;
}

/** The Finance approval: the order comparison and the similar bills. The project approver reads the same amounts. Host: `PaymentRequestPage`. */
export const FinanceApproval: React.FC<FinanceApprovalProps> = ({ detail }) => {
  const held = heldStep(detail);
  if (held?.step === 'project') {
    return <PayAmounts detail={detail} unbilled />;
  }
  if (held?.step !== 'finance') return null;
  return (
    <>
      <SimilarBills detail={detail} />
      {detail.may.record_match_lines && detail.request.procurement_id && <MatchLines key={held.id} detail={detail} held={held} notes="finance" />}
      <PayAmounts detail={detail} />
    </>
  );
};

/** The project approval could be skipped, but the purchase has no receipt lines to compute it from. */
export const NoReceipts: React.FC<{ detail: PaymentRequestDetail; className?: string }> = ({ detail, className }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const procurementId = detail.request.procurement_id;
  if (!detail.received_value_missing || !procurementId) return null;
  return (
    <StatusNotice {...STEP_NOTICE.plain} className={cn(STEP_NOTICE.plain.className, className)} icon={<Icon name="info" aria-hidden />} title={t('project.noReceiptsTitle', 'Received value not recorded')}>
      {t('project.noReceipts', 'The rule that skips the project approval is on, but this order has no receipt lines yet. The project approver still decides.')}{' '}
      <Link to={`/procurement/${procurementId}`} className="font-medium text-primary-text hover:underline">{t('project.recordReceipt', 'Record receipt')}</Link>
    </StatusNotice>
  );
};
