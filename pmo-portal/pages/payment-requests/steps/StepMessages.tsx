import type React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { currentSteps } from './stepModel';
import { StepNotice } from './stepParts';
import { useStepWords } from './stepWords';

/** Why this person cannot decide the open step. A step without any person is a notice of `PaymentRequestPage`. */
export const StepMessages: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const me = useAuth().currentUser?.id;
  const words = useStepWords();
  if (detail.request.status !== 'waiting' || detail.stuck) return null;
  const steps = currentSteps(detail.steps);
  const didBoth = (['documents', 'tax'] as const).every((step) => steps.get(step)?.status === 'done' && steps.get(step)?.decided_by === me);
  if (!didBoth || steps.get('finance')?.status !== 'waiting' || detail.may.decide_step_id) return null;
  return (
    <StepNotice icon="lock" title={t('refusal.secondPersonTitle', 'Another person must give the {{step}}', { step: words.step.finance })}>
      {t('messages.secondPerson', 'You finished both checks. One request needs the decisions of two people.')}
    </StepNotice>
  );
};
