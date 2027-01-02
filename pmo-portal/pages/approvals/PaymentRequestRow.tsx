import React from 'react';
import { useTranslation } from 'react-i18next';
import { Fact } from '@/pages/payment-requests/steps/stepParts';
import { exactMoney, requestMoney } from '@/pages/payment-requests/steps/stepModel';
import { usePaymentRequest } from '@/src/hooks/useProcurementRecords';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';

export interface PaymentRequestRowProps {
  row: WaitingDecisionRow;
  /** The reader chose this request in the queue, so its facts show. A list of requests reads none of them. */
  chosen?: boolean;
}

/**
 * What a waiting payment request shows under its title: who asked, how much and for which project, and where the decision is taken.
 * The queue around it already gives the number, the waiting time and the button that opens the request. Host: `WaitingDecisionSection.tsx`.
 */
export const PaymentRequestRow: React.FC<PaymentRequestRowProps> = ({ row, chosen = false }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests']);
  const request = usePaymentRequest(row.recordId, chosen).data?.request;
  return (
    <div className="basis-full">
      {request && (
        <dl className="mb-3 mt-2 flex flex-wrap gap-x-10 gap-y-3">
          <Fact label={t('paymentRequests:page.askedBy', 'Requested by')}>{request.requester_name ?? '—'}</Fact>
          <Fact label={t('paymentRequests:term.amount', 'Amount')}>{request.amount === null ? '—' : exactMoney(requestMoney(request).total, request.currency)}</Fact>
          <Fact label={t('paymentRequests:term.project', 'Project')}>{request.project_name ?? t('paymentRequests:term.overhead', 'Overhead')}</Fact>
        </dl>
      )}
      <p className="text-control text-muted-foreground">{t('approvals.hint', 'Check the documents on its page.')}</p>
    </div>
  );
};
