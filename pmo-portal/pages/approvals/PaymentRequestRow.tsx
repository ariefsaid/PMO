import React from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { buttonClasses } from '@/src/components/blocks/ActionButton/buttonClasses';
import { Icon } from '@/src/components/blocks/Icon';
import { useRowReturnState } from '@/src/hooks/useRowReturn';
import { WAITING_KIND_META } from '@/src/lib/approvals/waitingKinds';
import type { WaitingDecisionRow } from '@/src/lib/db/waitingDecisions';
import { daysOverdue } from '@/src/lib/format';

export interface PaymentRequestRowProps {
  row: WaitingDecisionRow;
}

/** What a waiting payment request shows under its title. The decision is taken on the page of the request, beside its files. Host: `WaitingDecisionSection.tsx`. */
export const PaymentRequestRow: React.FC<PaymentRequestRowProps> = ({ row }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const returnState = useRowReturnState();
  const days = daysOverdue(row.createdAt);
  const open = t('approvals.open', 'Open request');
  return (
    <div className="flex basis-full flex-wrap items-center justify-between gap-x-4 gap-y-3 text-control">
      <p className="text-muted-foreground">
        <span className="font-medium text-foreground">{days === null ? t('approvals.today', 'Today') : t('approvals.days', { count: days, defaultValue_one: '{{count}} day', defaultValue_other: '{{count}} days' })}</span>
        {' · '}<span>{t('approvals.hint', 'Check the documents on its page.')}</span>
      </p>
      <Link to={WAITING_KIND_META.payment_request.href?.(row.recordId) ?? '/approvals'} state={returnState} aria-label={`${open}, ${row.title}`} className={buttonClasses('primary', 'default', 'max-sm:w-full')}>
        {open}<Icon name="chev" aria-hidden />
      </Link>
    </div>
  );
};
