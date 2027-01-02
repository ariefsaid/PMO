import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { usePermission } from '@/src/auth/usePermission';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';

import { currentSteps, STEP_SETTINGS_PATH } from './stepModel';
import { StepNotice } from './stepParts';
import { useStepWords } from './stepWords';

/** Why nobody, or not this person, can decide the open step. */
export const StepMessages: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const me = useAuth().currentUser?.id;
  const may = usePermission();
  const words = useStepWords();
  const { request } = detail;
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
