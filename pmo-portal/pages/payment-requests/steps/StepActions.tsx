import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/src/components/blocks/ActionButton';
import { ReasonDialog } from '@/src/components/blocks/dialogs';
import { Icon } from '@/src/components/blocks/Icon';
import { MobileDecisionBar } from '@/src/components/templates/MobileDecisionBar';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useOrgId } from '@/src/hooks/useOrgId';
import { paymentRequestKeys, usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { TEXT_LIMITS, type PaymentRequestDetail, type PaymentRequestStep } from '@/src/lib/paymentRequests/contract';
import { parseRefusal, useRefusalLine } from '@/src/lib/refusals';
import { useStepReason, useStepStore } from './stepEntry';
import { heldStep } from './stepModel';

export interface StepActionsProps {
  detail: PaymentRequestDetail;
}

/** Approve and return for the open step this person holds (`decide`). Host: `PaymentRequestPage`. */
export const StepActions: React.FC<StepActionsProps> = ({ detail }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const narrow = useIsNarrow();
  const qc = useQueryClient();
  const orgId = useOrgId();
  const line = useRefusalLine();
  const reasonId = useId();
  const { decide } = usePaymentRequestMutations();
  const held = heldStep(detail);
  const { collectStepEntries, setStepRefusal } = useStepStore();
  const reason = useStepReason(held?.id ?? null);
  const [working, setWorking] = useState<'approve' | 'return' | null>(null);
  const [returning, setReturning] = useState(false);
  const [returnError, setReturnError] = useState<string | null>(null);
  const requestId = detail.request.id;
  useEffect(() => () => setStepRefusal(requestId, null), [requestId, setStepRefusal]);
  if (!held) return null;

  const makesInvoice = t('actions.finance', 'Approve and create invoice');
  const approve = t('actions.approve', 'Approve');
  const label: Record<PaymentRequestStep, string> = {
    project: approve, documents: t('actions.documents', 'Documents complete'), tax: t('actions.tax', 'Tax checked'),
    finance: narrow ? approve : makesInvoice, fast_track: narrow ? approve : makesInvoice,
  };
  /** The read decides again who may act, so a refused decision always loads the request again. */
  const refused = (error: unknown) => { setStepRefusal(requestId, { stepId: held.id, error }); void qc.invalidateQueries({ queryKey: paymentRequestKeys.all(orgId) }); };
  const onApprove = async () => {
    setWorking('approve');
    setStepRefusal(requestId, null);
    try {
      await decide.mutateAsync({ stepId: held.id, decision: 'approve', seen: held.seen, ...await collectStepEntries(held.id) });
    } catch (error) {
      refused(error);
    } finally {
      setWorking(null);
    }
  };
  const onReturn = async (comment: string) => {
    setWorking('return');
    setReturnError(null);
    setStepRefusal(requestId, null);
    try {
      await decide.mutateAsync({ stepId: held.id, decision: 'return', seen: held.seen, comment });
      setReturning(false);
    } catch (error) {
      setReturnError(parseRefusal(error)?.code === 'PR_CHANGED' ? t('refusal.readAgain', 'This request changed. Read it again.') : line(error));
      refused(error);
    } finally {
      setWorking(null);
    }
  };
  const openReturn = () => { setReturnError(null); setReturning(true); };
  const returnLabel = t('actions.return', 'Return');
  const blocked = reason !== null || working !== null;

  return (
    <>
      {narrow
        ? <MobileDecisionBar context={reason ?? undefined} label={reason ? t('actions.barWithReason', 'Decision. {{reason}}', { reason }) : t('actions.bar', 'Decision')} actions={[
            { key: 'return', label: returnLabel, onSelect: openReturn, disabled: working !== null },
            { key: 'approve', label: label[held.step], variant: 'primary', onSelect: () => void onApprove(), disabled: blocked, loading: working === 'approve' },
          ]} />
        : <div className="flex flex-wrap items-center justify-end gap-2">
            {reason && <span id={reasonId} className="flex items-center gap-2 text-control text-muted-foreground"><Icon name="info" aria-hidden className="size-4 shrink-0" />{reason}</span>}
            <Button variant="outline" disabled={working !== null} onClick={openReturn}>{returnLabel}</Button>
            <Button variant="primary" disabled={blocked} loading={working === 'approve'} aria-describedby={reason ? reasonId : undefined} onClick={() => void onApprove()}>
              <Icon name="check" aria-hidden />{label[held.step]}
            </Button>
          </div>}
      <ReasonDialog open={returning} kind="return" maxLength={TEXT_LIMITS.comment} helper="" actionsInlineOnMobile
        title={t('actions.returnTitle', 'Return {{request}}', { request: detail.request.description ?? detail.request.number })} confirmLabel={returnLabel}
        label={t('actions.returnComment', 'Comment for the requester')} loading={working === 'return'} error={returnError ?? undefined}
        onConfirm={(comment) => void onReturn(comment)} onCancel={() => setReturning(false)} />
    </>
  );
};
