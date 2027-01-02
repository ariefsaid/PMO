import type React from 'react';
import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '@/src/components/blocks/Icon';
import { StatusNotice } from '@/src/components/blocks/StatusNotice';
import { parseRefusal, useRefusalLine } from '@/src/lib/refusals';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useStepRefusal } from './stepEntry';
import { STEP_NOTICE } from './stepModel';
import { useStepWords } from './stepWords';

const GATES_OF_APPROVAL = ['awaiting_approval', 'gate_approval_before_order', 'gate_approval_before_payment'];

/** Why the last decision on this request was refused. Nothing was saved. */
export const StepRefusal: React.FC<{ detail: PaymentRequestDetail }> = ({ detail }) => {
  const { t } = useTranslation(['paymentRequestsSteps', 'paymentRequests']);
  const line = useRefusalLine();
  const words = useStepWords();
  const refusal = useStepRefusal(detail.request.id);
  if (!refusal) return null;
  const { request } = detail;
  const known = parseRefusal(refusal.error);
  const title = t('refusal.title', 'Cannot approve yet');
  const purchaseLink = request.procurement_id && <> <Link to={`/procurement/${request.procurement_id}`} className="font-medium text-primary-text hover:underline">{t('refusal.openPurchase', 'Open purchase')}</Link></>;

  if (known?.code === 'PR_NOT_HOLDER') {
    return <StatusNotice {...STEP_NOTICE.warning} icon={<Icon name="lock" aria-hidden />} title={t('refusal.notHolderTitle', 'You no longer hold this step')}>
      {t('refusal.notHolder', 'A change of role or of the step settings moved it to other people. The page is loaded again and nothing was saved.')}
    </StatusNotice>;
  }
  if (known?.code === 'PR_BAD_STATE' || known?.code === 'PR_CHANGED') {
    const decided = detail.steps.find((row) => row.id === refusal.stepId && row.status !== 'waiting');
    return <StatusNotice {...STEP_NOTICE.warning} icon={<Icon name="alert" aria-hidden />} title={decided?.decided_by_name ? t('refusal.decidedBy', '{{name}} decided this step first', { name: decided.decided_by_name }) : t('refusal.changedTitle', 'This request changed while you read it')}>
      {known.code === 'PR_CHANGED' ? t('refusal.stillHere', 'Another person changed this request. Nothing was saved, and what you typed is still here.') : t('refusal.changed', 'The page shows the new state. Nothing was saved.')}
    </StatusNotice>;
  }
  if (known?.code === 'PR_GATE') {
    const gate = known.text.trim();
    const body = gate === 'gate_receipt_before_invoice' ? t('refusal.gateReceipt', 'Your organisation requires a goods receipt before an invoice. Record the receipt first.')
      : GATES_OF_APPROVAL.includes(gate) ? t('refusal.gateApproval', 'Purchase {{purchase}} is not approved yet. The invoice can be created only after the purchase is approved.', { purchase: request.procurement_title ?? request.procurement_code ?? '' })
        : gate === 'purchase_closed' ? t('paymentRequests:gate.purchase_closed', 'The purchase is closed or cancelled.')
          : gate === 'gate_request_before_order' ? t('paymentRequests:gate.gate_request_before_order', 'The purchase needs a purchase request first.') : line(refusal.error);
    return <StatusNotice {...STEP_NOTICE.error} icon={<Icon name="alert" aria-hidden />} title={title}>{body}{purchaseLink}</StatusNotice>;
  }
  if (known?.code === 'PR_CURRENCY' && detail.order_comparison) {
    return <StatusNotice {...STEP_NOTICE.error} icon={<Icon name="alert" aria-hidden />} title={t('refusal.currencyTitle', 'It cannot be approved yet')}>{t('refusal.currency', 'The currency of the request ({{request}}) differs from the order ({{order}}). Return it to the requester to correct.', { request: request.currency, order: detail.order_comparison.currency })}</StatusNotice>;
  }
  const needsPurchase = known?.code === 'PR_ABOVE_APPROVED' || known?.code === 'PR_SUBCONTRACT_CAPTURE' || known?.code === 'PR_PURCHASE_UNKNOWN';
  return <StatusNotice {...STEP_NOTICE.error} icon={<Icon name="alert" aria-hidden />} title={known?.code === 'PR_SECOND_PERSON' ? t('refusal.secondPersonTitle', 'Another person must give the {{step}}', { step: words.step.finance }) : title}>{line(refusal.error)}{needsPurchase && purchaseLink}</StatusNotice>;
};
