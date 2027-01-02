import type React from 'react';
import { useTranslation } from 'react-i18next';
import { normallyChecksFastTrack } from '@/src/auth/policy';
import { useAuth } from '@/src/auth/useAuth';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { PayAmounts } from './PayAmounts';
import { SimilarBills } from './SimilarBills';
import { currentSteps, heldStep } from './stepModel';
import { StepNotice } from './stepParts';
import { useStepWords } from './stepWords';

export interface FastTrackProps {
  detail: PaymentRequestDetail;
}

/** The fast track check. The move to another handling is in the page's menu (`useMoveRoute`). Host: `PaymentRequestPage`. */
export const FastTrack: React.FC<FastTrackProps> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { currentUser, role } = useAuth();
  const me = currentUser?.id;
  const words = useStepWords();
  const { request } = detail;
  if (request.handling !== 'fast_track' || request.status !== 'waiting' || currentSteps(detail.steps).get('fast_track')?.status !== 'waiting') return null;
  const holds = heldStep(detail)?.step === 'fast_track';
  const holders = detail.holders.find((open) => open.step === 'fast_track')?.holders ?? [];
  const moved = detail.events.filter((event) => event.kind === 'route_changed').sort((a, b) => b.at.localeCompare(a.at))[0];
  const reasonBy = moved?.actor_name ?? request.requester_name ?? words.noName;
  return (
    <>
      <StepNotice tone="warning" title={t('fast.title', 'One check replaces all other steps')}>
        {request.handling_reason && t('fast.reason', 'Reason of {{name}}: “{{reason}}”', { name: reasonBy, reason: request.handling_reason })}
      </StepNotice>
      {holds ? <><SimilarBills detail={detail} /><PayAmounts detail={detail} estimate /></>
        : me === request.requester_id ? <StepNotice icon="lock" title={t('fast.ownTitle', 'You sent this request')}>{t('fast.own', 'An Executive or another Finance approver checks it.')}</StepNotice>
          : holders.length > 0 && <StepNotice icon="lock" title={t('fast.otherTitle', '{{names}} checks this request', { names: words.people(holders, undefined) })}>
            {/* Every Executive may check, except for a purchase that still needs an approval which is not theirs to give. */}
            {normallyChecksFastTrack(role) ? t('fast.other', 'Its purchase is not approved yet, and the amount is above your approval limit.') : undefined}
          </StepNotice>}
    </>
  );
};
