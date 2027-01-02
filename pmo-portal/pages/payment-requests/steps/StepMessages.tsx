import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import { formatDay } from '@/src/lib/format';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

import { currentSteps, exactMoney, STEP_SETTINGS_PATH } from './stepModel';
import { StepNotice } from './stepParts';
import { useStepWords } from './stepWords';

/** Why nobody, or not this person, can decide the open step. After the approval: what the connected system did with the bill, and who chose the tax of a fast track bill. */
export const StepMessages: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const me = useAuth().currentUser?.id;
  const may = usePermission();
  const words = useStepWords();
  const { request } = detail;
  if (request.status === 'approved') return <ApprovedMessages detail={detail} />;
  if (request.status !== 'waiting') return null;
  if (detail.stuck) {
    return (
      <StepNotice tone="warning" title={t('messages.stuckTitle', 'This request waits for another approver')}>
        {t('messages.stuck', 'The only approver is the person who sent it. An Admin must name another person.')}
        {may('manage', 'paymentRequest') && <> <Link to={STEP_SETTINGS_PATH} className="font-medium text-primary-text hover:underline">{t('messages.openSettings', 'Open step settings')}</Link></>}
      </StepNotice>
    );
  }
  const steps = currentSteps(detail.steps);
  const didBoth = (['documents', 'tax'] as const).every((step) => steps.get(step)?.status === 'done' && steps.get(step)?.decided_by === me);
  if (!didBoth || steps.get('finance')?.status !== 'waiting' || detail.may.decide_step_id) return null;
  return (
    <StepNotice icon="lock" title={t('refusal.secondPersonTitle', 'Another person must give the {{step}}', { step: words.step.finance })}>
      {t('messages.secondPerson', 'You finished both checks. One request needs the decisions of two people.')}
    </StepNotice>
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
        <StepNotice tone="error" title={t('messages.notCreatedTitle', 'The ERP did not create the invoice')}>
          {push.message && <>{t('messages.erpMessage', '“{{message}}”', { message: push.message })}{' '}</>}{t('messages.notCreated', 'The Finance approver or an Admin sends it again.')}
        </StepNotice>)}
      {push?.state === 'amount_differs' && (
        <StepNotice tone="error" title={t('messages.amountDiffersTitle', 'The invoice in the ERP has another amount')}>
          {push.request_total !== null && push.bill_total !== null ? t('messages.amountDiffers', 'Request: {{request}}. ERP: {{bill}}. Both after withheld tax.', { request: show(push.request_total), bill: show(push.bill_total) }) : null}
        </StepNotice>)}
      {request.handling === 'fast_track' && tax && (
        <StepNotice title={tax.withheld_type
          ? tax.withheld_amount === null ? t('amounts.taxOfType', '{{type}} withheld', { type: words.taxType[tax.withheld_type] }) : t('messages.taxChosen', '{{type}} withheld: {{amount}}', { type: words.taxType[tax.withheld_type], amount: show(tax.withheld_amount) })
          : t('messages.noTax', 'No tax withheld')}>
          {t('amounts.chosenBy', 'Withheld tax chosen by {{name}}, {{date}}', { name: tax.by_name ?? words.noName, date: formatDay(tax.at) })}
        </StepNotice>)}
    </>
  );
};
