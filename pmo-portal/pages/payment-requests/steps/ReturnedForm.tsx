import type React from 'react';
import { useTranslation } from 'react-i18next';
import { Undo2Icon } from 'lucide-react';
import { StepMark } from '@/src/components/blocks/LifecycleStepper';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { formatDecisionDateTime } from '@/src/lib/format';
import type { PaymentRequestDetail, PaymentRequestFields } from '@/src/lib/paymentRequests/contract';
import { documentKey, type FormFile } from '../documentFiles';
import { stepsAfterResend, STEP_NOTICE, type ResendStep } from './stepModel';
import { useStepWords } from './stepWords';

export interface ReturnedFormProps {
  detail: PaymentRequestDetail;
  /** What stands in the form now: the fields that a save sends, and the files. */
  form: { fields: PaymentRequestFields; files: readonly FormFile[] };
}

/** The fields that differ from the saved request. */
const changedFields = (request: PaymentRequestDetail['request'], fields: PaymentRequestFields): Partial<PaymentRequestFields> =>
  Object.fromEntries(Object.entries(fields).filter(([key, value]) => (value ?? '') !== (request[key as keyof PaymentRequestFields] ?? '')));

/** The documents whose files differ from those of the last send, in the saved request or in the form. */
function changedDocuments({ documents, events, request }: PaymentRequestDetail, files: readonly FormFile[]): PaymentRequestDetail['documents'] {
  const sentAt = events.filter((event) => event.kind === 'sent' || event.kind === 'sent_again').map((event) => event.at).sort().at(-1) ?? request.sent_at ?? '';
  const taken = new Set(events.flatMap((event) => (event.kind === 'file_unlinked' && event.at > sentAt ? [event.data.document_id] : [])));
  return documents.filter((document) => {
    const now = files.filter((file) => file.documents.includes(documentKey(document)));
    return taken.has(document.id) || now.length !== document.file_ids.length || now.some(({ saved }) => !saved || saved.uploaded_at > sentAt || !document.file_ids.includes(saved.id));
  });
}

/** What a returned request adds to its form: the comment of the person who returned it, and the checks that run again. Host: `PaymentRequestPage`. */
export const ReturnedForm: React.FC<ReturnedFormProps> = ({ detail, form }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const words = useStepWords();
  const back = detail.steps.filter((row) => row.status === 'returned').sort((a, b) => (b.decided_at ?? '').localeCompare(a.decided_at ?? ''))[0];
  const after = stepsAfterResend(detail, { fields: changedFields(detail.request, form.fields), replacedDocuments: changedDocuments(detail, form.files) });
  const reasonOf = (step: ResendStep): string => {
    switch (step.reason.kind) {
      case 'document': return t('returned.documentChanged', '{{document}} changed', { document: step.reason.name });
      case 'facts': return t('returned.factsChanged', 'You changed what it checks');
      case 'unfinished': return after.filter((other) => other.repeats && (other.step === 'documents' || other.step === 'tax')).length > 1 && step.step === 'tax'
        ? t('returned.unfinishedTogether', 'Not finished, runs at the same time') : t('returned.unfinished', 'Not finished');
      case 'kept': return step.step === 'project' ? t('returned.repeatsOnAmount', 'Repeated if you change the amount') : t('returned.repeatsOnFacts', 'Repeated if you change a file or an amount');
    }
  };
  return (
    <div className="mb-[var(--space-panel-gap)] grid w-full gap-[var(--space-panel-gap)]">
      {back && (
        <StatusNotice {...STEP_NOTICE.warning} icon={<Undo2Icon aria-hidden />} title={t('returned.title', '{{name}} returned this request to you', { name: back.decided_by_name ?? words.noName })} end={back.decided_at ? formatDecisionDateTime(new Date(back.decided_at)) : undefined}>
          {back.comment && t('returned.quote', '“{{comment}}”', { comment: back.comment })}
        </StatusNotice>)}
      <RecordSection title={t('returned.after', 'After you send again')}>
        <ul className="grid gap-3 text-control">
          {after.map((step) => (
            <li key={step.step} className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-2.5">
              <StepMark state={step.repeats ? 'waiting' : 'done'} />
              <span className="min-w-0"><span className="block font-medium text-foreground">{step.repeats ? words.step[step.step] : t('returned.stays', '{{step}} stays valid', { step: words.step[step.step] })}</span>
                <span className="block text-muted-foreground">{reasonOf(step)}</span></span>
            </li>))}
        </ul>
      </RecordSection>
    </div>
  );
};
