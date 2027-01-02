import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextArea } from '@/src/components/blocks/fields';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { TEXT_LIMITS, type PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { useStepEntry } from './stepEntry';
import { exactMoney, heldStep, requestMoney } from './stepModel';
import { Fact, Figures } from './stepParts';
import { useWithheldTax } from './useWithheldTax';
import { WithheldTaxFields } from './withheldTax';

export interface TaxCheckProps {
  detail: PaymentRequestDetail;
}

/** The tax check: the withheld tax type and amount. Host: `PaymentRequestPage`. */
export const TaxCheck: React.FC<TaxCheckProps> = ({ detail }) => {
  const held = heldStep(detail);
  return held?.step === 'tax' ? <TaxPanel key={held.id} detail={detail} stepId={held.id} /> : null;
};

const TaxPanel: React.FC<{ detail: PaymentRequestDetail; stepId: string }> = ({ detail, stepId }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { request } = detail;
  const money = requestMoney(request);
  const tax = useWithheldTax({ net: money.net, limit: request.amount ?? 0, supplierId: request.supplier_id });
  const [comment, setComment] = useState('');
  const noNumber = request.supplier_has_tax_number === false;
  const show = (value: number) => exactMoney(value, request.currency);
  useStepEntry(stepId, 'tax', {
    reason: tax.missing === 'choice' ? t('tax.chooseFirst', 'Choose the withheld tax') : tax.missing === 'amount' ? t('tax.fillFirst', 'Fill in the withheld amount')
      : tax.missing === 'above' ? t('tax.correctFirst', 'Correct the withheld amount') : noNumber && comment.trim() === '' ? t('tax.commentFirst', 'Write a comment: this supplier has no tax number') : null,
    input: () => ({ taxType: tax.value?.type ?? null, taxAmount: tax.value?.type ? tax.value.amount : null, comment: comment.trim() || null }),
  });
  const withheld = tax.value?.amount ?? null;
  return (
    <RecordSection title={t('tax.title', 'Withheld tax')} data-testid="tax-check">
      <div className="grid gap-4">
        <dl className="flex flex-wrap gap-x-10 gap-y-3">
          {/* The read says whether the supplier has a tax number. The number itself stands on the supplier's page. */}
          <Fact label={t('tax.supplierNumber', 'Supplier tax number')}>{noNumber ? t('tax.noNumber', 'None on record') : request.supplier_has_tax_number ? t('tax.hasNumber', 'On record') : t('tax.unknownNumber', 'Not known')}</Fact>
          <Fact label={t('amounts.net', 'Before tax')}>{show(money.net)}</Fact>
          <Fact label={t('amounts.vat', 'VAT')}>{show(money.tax)}</Fact>
        </dl>
        <WithheldTaxFields tax={tax} net={money.net} currency={request.currency ?? ''} id="tax-check-amount" />
        <Figures className="border-t border-border pt-3" rows={[
          { key: 'total', label: t('amounts.total', 'Invoice total'), value: show(money.total) },
          { key: 'withheld', label: t('amounts.withheld', 'Withheld tax'), value: withheld === null ? '—' : withheld === 0 ? show(0) : `−${show(withheld)}` },
          { key: 'paid', label: t('amounts.paid', 'Paid to supplier'), value: withheld === null ? '—' : show((Math.round(money.total * 100) - Math.round(withheld * 100)) / 100), total: true },
        ]} />
        <TextArea rows={1} maxLength={TEXT_LIMITS.comment} required={noNumber} value={comment} onChange={setComment} placeholder={t('tax.commentPlaceholder', 'The requester can read it')}
          label={noNumber ? t('tax.comment', 'Comment') : <>{t('tax.comment', 'Comment')} <span className="font-normal text-muted-foreground">{t('tax.optional', '(optional)')}</span></>} />
      </div>
    </RecordSection>
  );
};
