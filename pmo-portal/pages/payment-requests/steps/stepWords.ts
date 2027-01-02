import { useTranslation } from 'react-i18next';
import type { PaymentRequestStep, PersonName, WithheldTaxType } from '@/src/lib/paymentRequests/contract';
import type { StepView } from './stepModel';

/** The names of the steps, their states and the people who hold them, in the reader's language. */
export function useStepWords() {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests']);
  const step: Record<PaymentRequestStep, string> = {
    project: t('paymentRequests:step.project', 'Project approval'), documents: t('paymentRequests:step.documents', 'Document check'), tax: t('paymentRequests:step.tax', 'Tax check'),
    finance: t('paymentRequests:step.finance', 'Finance approval'), fast_track: t('paymentRequests:step.fast_track', 'Fast track check'),
  };
  const stepState: Record<StepView, string> = {
    done: t('paymentRequests:stepStatus.done', 'Done'), waiting: t('paymentRequests:stepStatus.waiting', 'Waiting'), upcoming: t('strip.notStarted', 'Not started'),
    skipped: t('paymentRequests:stepStatus.skipped', 'Skipped'), returned: t('paymentRequests:stepStatus.returned', 'Returned'), cancelled: t('paymentRequests:stepStatus.cancelled', 'Cancelled'),
    rejected: t('paymentRequests:status.rejected', 'Rejected'),
  };
  const taxType: Record<WithheldTaxType, string> = { pph23: t('paymentRequests:taxType.pph23', 'PPh 23'), pph4_2: t('paymentRequests:taxType.pph4_2', 'PPh 4(2)') };
  return {
    step, stepState, stepStatus: { cancelled: stepState.cancelled }, taxType,
    noName: t('people.unknown', 'somebody'),
    /** "you or Tono": the reader first, then the others. */
    people: (holders: readonly PersonName[], me: string | undefined): string => {
      const others = holders.filter((person) => person.id !== me).map((person) => person.name);
      const names = others.length < holders.length ? [t('people.you', 'you'), ...others] : others;
      return names.length < 2 ? names.join('') : t('people.or', '{{names}} or {{last}}', { names: names.slice(0, -1).join(', '), last: names[names.length - 1] });
    },
  };
}
