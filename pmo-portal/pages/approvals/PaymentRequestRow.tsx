import React from 'react';
import { useTranslation } from 'react-i18next';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';

export interface PaymentRequestRowProps {
  row: WaitingDecisionRow;
}

/**
 * What a waiting payment request shows under its title. The queue around it already gives the number, the waiting time and the button that
 * opens the request, so this line only says where the decision is taken: beside the files. Host: `WaitingDecisionSection.tsx`.
 */
export const PaymentRequestRow: React.FC<PaymentRequestRowProps> = () => {
  const { t } = useTranslation('paymentRequestsSteps');
  return <p className="basis-full text-control text-muted-foreground">{t('approvals.hint', 'Check the documents on its page.')}</p>;
};
