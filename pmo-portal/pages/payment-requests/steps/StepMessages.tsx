import type React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { formatDay } from '@/src/lib/format';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

import { currentSteps, exactMoney, STEP_NOTICE } from './stepModel';
import { useStepWords } from './stepWords';

/** Why this person cannot decide the open step. The header of the page says when nobody can. After the approval: what the connected system did with the bill, and who chose the tax of a fast track bill. */
export const StepMessages: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const me = useAuth().currentUser?.id;
  const words = useStepWords();
  const { request } = detail;
  if (request.status === 'approved') return <ApprovedMessages detail={detail} />;
  if (request.status !== 'waiting') return null;
  const steps = currentSteps(detail.steps);
  const didBoth = (['documents', 'tax'] as const).every((step) => steps.get(step)?.status === 'done' && steps.get(step)?.decided_by === me);
  if (!didBoth || steps.get('finance')?.status !== 'waiting' || detail.may.decide_step_id) return null;
  return (
    <StatusNotice {...STEP_NOTICE.plain} icon={<Icon name="lock" aria-hidden />} title={t('refusal.secondPersonTitle', 'Another person must give the {{step}}', { step: words.step.finance })}>
      {t('messages.secondPerson', 'You finished both checks. One request needs the decisions of two people.')}
    </StatusNotice>
  );
};

const ApprovedMessages: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const words = useStepWords();
  const { request, bill_push: push, tax_choice: tax } = detail;
  const show = (value: number) => exactMoney(value, request.currency);
  return (
    <>
      {push?.state === 'not_created' && (
        <StatusNotice {...STEP_NOTICE.error} icon={<Icon name="alert" aria-hidden />} title={t('messages.notCreatedTitle', 'The ERP did not create the invoice')}>
          {push.message && <>{t('messages.erpMessage', '“{{message}}”', { message: push.message })}{' '}</>}{t('messages.notCreated', 'The Finance approver or an Admin sends it again.')}
        </StatusNotice>)}
      {push?.state === 'amount_differs' && (
        <StatusNotice {...STEP_NOTICE.error} icon={<Icon name="alert" aria-hidden />} title={t('messages.amountDiffersTitle', 'The invoice in the ERP has another amount')}>
          {push.request_total !== null && push.bill_total !== null ? t('messages.amountDiffers', 'Request: {{request}}. ERP: {{bill}}. Both after withheld tax.', { request: show(push.request_total), bill: show(push.bill_total) }) : null}
        </StatusNotice>)}
      {request.handling === 'fast_track' && tax && (
        <StatusNotice {...STEP_NOTICE.plain} icon={<Icon name="info" aria-hidden />} title={tax.withheld_type
          ? tax.withheld_amount === null ? t('amounts.taxOfType', '{{type}} withheld', { type: words.taxType[tax.withheld_type] }) : t('messages.taxChosen', '{{type}} withheld: {{amount}}', { type: words.taxType[tax.withheld_type], amount: show(tax.withheld_amount) })
          : t('messages.noTax', 'No tax withheld')}>
          {t('amounts.chosenBy', 'Withheld tax chosen by {{name}}, {{date}}', { name: tax.by_name ?? words.noName, date: formatDay(tax.at) })}
        </StatusNotice>)}
    </>
  );
};
