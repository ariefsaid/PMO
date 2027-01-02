import React from 'react';
import { useTranslation } from 'react-i18next';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';
import { exactMoney } from '@/pages/payment-requests/steps/stepModel';

export interface PaymentRequestRowProps {
  row: WaitingDecisionRow;
}

/**
 * What a waiting payment request shows under its title: who asks, for which project and how much, and that the decision is taken on its page,
 * beside the files. The queue around it gives the number, the waiting time and the button that opens the request. Host: `WaitingDecisionSection.tsx`.
 */
export const PaymentRequestRow: React.FC<PaymentRequestRowProps> = ({ row }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const facts = [row.requesterName, row.projectName, row.amount != null && row.currency ? exactMoney(row.amount, row.currency) : null].filter(Boolean);
  return (
    <div className="basis-full space-y-1 text-control">
      {facts.length > 0 && <p data-testid="payment-request-facts" className="tabular-nums">{facts.join(' · ')}</p>}
      <p className="text-muted-foreground">{t('approvals.hint', 'Check the documents on its page.')}</p>
    </div>
  );
};
