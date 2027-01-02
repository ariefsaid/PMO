import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { usePaymentRequestSettings } from '@/src/hooks/useProcurementRecords';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { MatchLines } from './MatchLines';
import { PayAmounts } from './PayAmounts';
import { SimilarBills } from './SimilarBills';
import { currentSteps, heldStep } from './stepModel';
import { StepNotice } from './stepParts';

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
      {detail.may.record_match_lines && detail.request.procurement_id && <MatchLines key={held.id} detail={detail} stepId={held.id} notes="finance" />}
      <PayAmounts detail={detail} />
    </>
  );
};

/** The project approval could be skipped, but the purchase has no receipt lines to compute it from. */
export const NoReceipts: React.FC<{ detail: PaymentRequestDetail; className?: string }> = ({ detail, className }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const procurementId = detail.request.procurement_id;
  const applies = detail.request.status === 'waiting' && detail.request.handling !== 'fast_track' && procurementId !== null && detail.order_comparison?.received_value === 0 && currentSteps(detail.steps).get('project')?.status === 'waiting';
  // Only an Admin may read the settings, so only an Admin who approves the project learns that the rule is on.
  const settings = usePaymentRequestSettings(usePermission()('manage', 'paymentRequest') && applies);
  if (!applies || !settings.data?.skip_project_approval) return null;
  return (
    <StepNotice className={className} title={t('project.noReceiptsTitle', 'Received value not recorded')}>
      {t('project.noReceipts', 'The rule that skips the project approval is on, but this order has no receipt lines yet. The project approver still decides.')}{' '}
      <Link to={`/procurement/${procurementId}`} className="font-medium text-primary-text hover:underline">{t('project.recordReceipt', 'Record receipt')}</Link>
    </StepNotice>
  );
};
