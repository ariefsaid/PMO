import type React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import type { FastTrackBlock, PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { PayAmounts } from './PayAmounts';
import { SimilarBills } from './SimilarBills';
import { useStepEntry } from './stepEntry';
import { currentSteps, heldStep, STEP_NOTICE } from './stepModel';
import { useStepWords } from './stepWords';

export interface FastTrackProps {
  detail: PaymentRequestDetail;
}

/** The fast track check. The move to another handling is in the page's menu (`useMoveRoute`). Host: `PaymentRequestPage`. */
export const FastTrack: React.FC<FastTrackProps> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const me = useAuth().currentUser?.id;
  const words = useStepWords();
  const { request } = detail;
  const why: Record<FastTrackBlock, string> = {
    paused: t('fast.blocked.paused', 'Payment requests are paused in this organisation.'),
    own_request: t('fast.blocked.own_request', 'You sent this request. Another person checks it.'),
    not_eligible: t('fast.blocked.not_eligible', 'Your role or the step settings changed. An Executive or a Finance approver checks it.'),
    erp_owned: t('fast.blocked.erp_owned', 'The ERP owns purchases, so the fast track cannot create the invoice. Return the request or use the normal steps.'),
    purchase_closed: t('fast.blocked.purchase_closed', 'Its purchase was rejected or cancelled.'),
    purchase_waiting: t('fast.blocked.purchase_waiting', 'Its purchase is not approved yet. Approve the purchase first, then check this request.'),
    needs_purchase_approver: t('fast.blocked.needs_purchase_approver', 'Its purchase is not approved yet, and you are not an approver of that purchase. An approver of the purchase checks this request.'),
  };
  const blocked = detail.may.fast_track_blocked && why[detail.may.fast_track_blocked];
  const held = heldStep(detail);
  useStepEntry(held?.step === 'fast_track' ? held.id : null, 'fast', { reason: blocked });
  if (request.handling !== 'fast_track' || request.status !== 'waiting' || currentSteps(detail.steps).get('fast_track')?.status !== 'waiting') return null;
  const holds = held?.step === 'fast_track';
  const holders = detail.holders.find((open) => open.step === 'fast_track')?.holders ?? [];
  const moved = detail.events.filter((event) => event.kind === 'route_changed').sort((a, b) => b.at.localeCompare(a.at))[0];
  const reasonBy = moved?.actor_name ?? request.requester_name ?? words.noName;
  return (
    <>
      <StatusNotice {...STEP_NOTICE.warning} icon={<Icon name="alert" aria-hidden />} title={t('fast.title', 'One check replaces all other steps')}>
        {request.handling_reason && t('fast.reason', 'Reason of {{name}}: “{{reason}}”', { name: reasonBy, reason: request.handling_reason })}
      </StatusNotice>
      {blocked && <StatusNotice {...STEP_NOTICE.plain} icon={<Icon name="lock" aria-hidden />} title={t('fast.blockedTitle', 'You cannot approve this request now')}>{blocked}</StatusNotice>}
      {holds ? <><SimilarBills detail={detail} /><PayAmounts detail={detail} estimate /></>
        : blocked ? null : me === request.requester_id ? <StatusNotice {...STEP_NOTICE.plain} icon={<Icon name="lock" aria-hidden />} title={t('fast.ownTitle', 'You sent this request')}>{t('fast.own', 'An Executive or another Finance approver checks it.')}</StatusNotice>
          : holders.length > 0 && <StatusNotice {...STEP_NOTICE.plain} icon={<Icon name="lock" aria-hidden />} title={t('fast.otherTitle', '{{names}} checks this request', { names: words.people(holders, undefined) })} />}
    </>
  );
};
