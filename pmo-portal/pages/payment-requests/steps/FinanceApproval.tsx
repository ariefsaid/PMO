import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { usePaymentRequestSettings } from '@/src/hooks/useProcurementRecords';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { MatchLines } from './MatchLines';
import { PayAmounts } from './PayAmounts';
import { SimilarBills } from './SimilarBills';
import { heldStep } from './stepModel';
import { StepNotice } from './stepParts';

export interface FinanceApprovalProps {
  detail: PaymentRequestDetail;
  /** The page shows the amounts of the project approver with the facts of the invoice. */
  amountsInFacts?: boolean;
}

/** The Finance approval: the order comparison and the similar bills. The project approver reads the same amounts. Host: `PaymentRequestPage`. */
export const FinanceApproval: React.FC<FinanceApprovalProps> = ({ detail, amountsInFacts = false }) => {
  const held = heldStep(detail);
  if (held?.step === 'project') {
    return <>{detail.order_comparison?.received_value === 0 && detail.request.procurement_id && <NoReceipts procurementId={detail.request.procurement_id} />}{!amountsInFacts && <PayAmounts detail={detail} unbilled />}</>;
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
const NoReceipts: React.FC<{ procurementId: string }> = ({ procurementId }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  // Only an Admin may read the settings, so only an Admin who approves the project learns that the rule is on.
  const settings = usePaymentRequestSettings(usePermission()('manage', 'paymentRequest'));
  if (!settings.data?.skip_project_approval) return null;
  return (
    <StepNotice title={t('project.noReceiptsTitle', 'Received value not recorded')}>
      {t('project.noReceipts', 'The rule that skips the project approval is on, but this order has no receipt lines yet. The project approver still decides.')}{' '}
      <Link to={`/procurement/${procurementId}`} className="font-medium text-primary-text hover:underline">{t('project.recordReceipt', 'Record receipt')}</Link>
    </StepNotice>
  );
};
