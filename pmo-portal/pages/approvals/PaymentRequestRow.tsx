import React from 'react';
import { useTranslation } from 'react-i18next';
import { Fact } from '@/pages/payment-requests/steps/stepParts';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';
import { exactMoney } from '@/pages/payment-requests/steps/stepModel';

export interface PaymentRequestRowProps {
  row: WaitingDecisionRow;
  /** The reader chose this request in the queue, so its facts show with their names. */
  chosen?: boolean;
}

/**
 * What a waiting payment request shows under its title: who asks, for which project and how much, and that the decision is taken on its page,
 * beside the files. The chosen request shows the facts with their names. The queue around it gives the number, the waiting time and the button
 * that opens the request. Host: `WaitingDecisionSection.tsx`.
 */
export const PaymentRequestRow: React.FC<PaymentRequestRowProps> = ({ row, chosen = false }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests']);
  const amount = row.amount != null && row.currency ? exactMoney(row.amount, row.currency) : null;
  const facts = [row.requesterName, row.projectName, amount].filter(Boolean);
  return (
    <div className="basis-full space-y-1 text-control">
      {facts.length > 0 && (chosen ? (
        <dl data-testid="payment-request-facts" className="mb-3 mt-2 flex flex-wrap gap-x-10 gap-y-3">
          <Fact label={t('paymentRequests:page.askedBy', 'Requested by')}>{row.requesterName ?? '—'}</Fact>
          <Fact label={t('paymentRequests:term.amount', 'Amount')}>{amount ?? '—'}</Fact>
          <Fact label={t('paymentRequests:term.project', 'Project')}>{row.projectName ?? t('paymentRequests:term.overhead', 'Overhead')}</Fact>
        </dl>
      ) : <p data-testid="payment-request-facts" className="tabular-nums">{facts.join(' · ')}</p>)}
      <p className="text-muted-foreground">{t('approvals.hint', 'Check the documents on its page.')}</p>
    </div>
  );
};
