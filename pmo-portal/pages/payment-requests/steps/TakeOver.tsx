import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/src/components/blocks/ActionButton';
import { FieldError } from '@/src/components/blocks/form';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useRefusalLine } from '@/src/lib/refusals';
import { StepMessages } from './StepMessages';
import { STEP_NOTICE } from './stepModel';
import { StepRefusal } from './StepRefusal';
import { useStepWords } from './stepWords';

export interface TakeOverProps {
  detail: PaymentRequestDetail;
}

/**
 * Finance takes over a returned request of a member who is no longer active (`takeOver`). It is also the one place of the page that is
 * there in every state, so the last refusal and the reasons why this person cannot decide stand here. Host: `PaymentRequestPage`.
 */
export const TakeOver: React.FC<TakeOverProps> = ({ detail }) => (
  <>
    <StepRefusal detail={detail} />
    <StepMessages detail={detail} />
    {detail.may.take_over && <TakeOverNotice detail={detail} />}
  </>
);

const TakeOverNotice: React.FC<TakeOverProps> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const line = useRefusalLine();
  const words = useStepWords();
  const { takeOver } = usePaymentRequestMutations();
  const [error, setError] = useState<string | null>(null);
  const name = detail.request.requester_name ?? words.noName;
  const run = async () => {
    setError(null);
    try {
      await takeOver.mutateAsync(detail.request.id);
    } catch (refused) {
      setError(line(refused));
    }
  };
  return (
    <StatusNotice {...STEP_NOTICE.plain} icon={<Icon name="user" aria-hidden />} title={t('takeOver.title', '{{name}} is no longer active', { name })}
      end={<Button variant="outline" loading={takeOver.isPending} onClick={() => void run()}>{t('takeOver.action', 'Take over')}</Button>}>
      {t('takeOver.text', 'Take it over to correct it and send it again. The history names you and {{name}}.', { name })}
      <FieldError>{error}</FieldError>
    </StatusNotice>
  );
};
