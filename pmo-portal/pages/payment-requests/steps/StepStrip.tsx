import type React from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/src/auth/useAuth';
import { LifecycleStepper, type LifecycleStep, type StepState } from '@/src/components/blocks/LifecycleStepper';
import { formatDay } from '@/src/lib/format';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { approvedAt, stepsOfRequest, type StepView } from './stepModel';
import { useStepWords } from './stepWords';

export interface StepStripProps {
  detail: PaymentRequestDetail;
  /** The page names the people of the open steps already, so a step gives its date only. */
  short?: boolean;
}

const STATE: Record<StepView, StepState> = { done: 'done', waiting: 'waiting', upcoming: 'upcoming', skipped: 'skipped', returned: 'returned', cancelled: 'upcoming', rejected: 'returned' };

/** The steps of a request with their people and their states. Host: `PaymentRequestPage`. */
export const StepStrip: React.FC<StepStripProps> = ({ detail, short = false }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests']);
  const me = useAuth().currentUser?.id;
  const words = useStepWords();
  const { request } = detail;
  if (request.status === 'draft' || request.origin === 'imported') return null;
  const ended = detail.events.find((event) => event.kind === request.status && (event.kind === 'cancelled' || event.kind === 'rejected'));
  const closedText = () => {
    if (!ended) return words.stepStatus.cancelled;
    const date = formatDay(ended.at);
    if (ended.data.reason === 'purchase_cancelled') return t('strip.closedBySystem', 'Closed by the system, {{date}}', { date });
    return t('strip.cancelledBy', 'Cancelled by {{name}}, {{date}}', { name: ended.actor_name ?? words.noName, date });
  };
  const ends = request.status === 'cancelled' || request.status === 'rejected';
  const decided = (name: string | null, at: string | null) => t('strip.decided', '{{name}}, {{date}}', { name: name ?? words.noName, date: formatDay(at ?? '') });

  const steps = stepsOfRequest(detail).map(({ key, state, row }): LifecycleStep => {
    const label = key === 'payment' ? t('strip.payment', 'Payment') : words.step[key];
    const base = { label, state: STATE[state], stateText: words.stepState[state] };
    // A step that never opened was not cancelled: it did not begin.
    if (ends && row === null && state !== 'rejected') return { ...base, stateText: t('strip.neverStarted', 'Never started'), detail: t('strip.neverStarted', 'Never started') };
    if (key === 'payment') {
      if (state === 'done') return { ...base, detail: t('strip.paid', 'Paid') };
      if (state === 'waiting') {
        if (detail.bill_push?.state === 'not_created') return { ...base, detail: t('strip.notCreated', 'Invoice not created in the ERP') };
        if (detail.bill_push?.state === 'amount_differs') return { ...base, detail: t('strip.amountDiffers', 'The amount in the ERP differs') };
        if (request.bill_state === 'to_push') return { ...base, detail: t('strip.waitsForErp', 'Waiting for the invoice to be created in the ERP') };
        return { ...base, detail: t('strip.waitsForFinance', 'Waiting for Finance since {{date}}', { date: formatDay(approvedAt(detail) ?? request.updated_at) }) };
      }
      if (short && state === 'upcoming' && request.wanted_payment_date) return { ...base, detail: t('strip.wanted', 'Wanted by {{date}}', { date: formatDay(request.wanted_payment_date) }) };
    }
    switch (state) {
      case 'done': return { ...base, detail: decided(row?.decided_by_name ?? null, row?.decided_at ?? null) };
      case 'skipped': return { ...base, detail: t('strip.skipped', 'Not needed: the order is approved and already received') };
      case 'returned': return { ...base, detail: t('strip.returnedBy', 'Returned by {{name}}, {{date}}', { name: row?.decided_by_name ?? words.noName, date: formatDay(row?.decided_at ?? '') }) };
      case 'cancelled': return { ...base, detail: closedText() };
      case 'rejected': return { ...base, crossed: true, detail: ended ? t('strip.rejectedBy', 'Rejected by {{name}}, {{date}}', { name: ended.actor_name ?? words.noName, date: formatDay(ended.at) }) : words.stepState.rejected };
      case 'waiting': {
        const open = detail.holders.find((holder) => holder.step === key);
        if (!open?.holders.length) return { ...base, detail: t('strip.noHolder', 'No other approver') };
        if (short) return { ...base, detail: t('strip.waitsSince', 'Waiting since {{date}}', { date: formatDay(open.opened_at) }) };
        return { ...base, detail: t('strip.waitsFor', 'Waiting for {{names}} since {{date}}', { names: words.people(open.holders, me), date: formatDay(open.opened_at) }) };
      }
      default: return { ...base, detail: t('strip.notStarted', 'Not started') };
    }
  });
  return <LifecycleStepper variant="cells" steps={steps} aria-label={t('strip.label', 'Steps of this request')} />;
};
