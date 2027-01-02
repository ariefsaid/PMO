import type React from 'react';
import { useTranslation } from 'react-i18next';
import { RecordSection } from '@/src/components/blocks/RecordSection';
import { useIsNarrow } from '@/src/hooks/useIsNarrow';
import { useVendorTaxDefault } from '@/src/hooks/useVendorTaxDefault';
import { formatDay, formatNumberExact } from '@/src/lib/format';
import type { PaymentRequestDetail } from '@/src/lib/paymentRequests/contract';
import { isPphType, suggestWithheld } from '@/src/lib/vendorWithholding';
import { exactMoney, requestMoney } from './stepModel';
import { Figures } from './stepParts';
import { useStepWords } from './stepWords';

const minus = (a: number, b: number) => (Math.round(a * 100) - Math.round(b * 100)) / 100;

/** What will be paid, beside what was ordered, received and billed. `estimate`: no tax check decides the withheld tax before the payment. */
export const PayAmounts: React.FC<{ detail: PaymentRequestDetail; estimate?: boolean; /** Adds what was received and is not billed yet. */ unbilled?: boolean }> = ({ detail, estimate = false, unbilled = false }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { taxType, noName } = useStepWords();
  const narrow = useIsNarrow();
  const { request, order_comparison: order } = detail;
  const saved = useVendorTaxDefault(estimate ? request.supplier_id : null);
  const money = requestMoney(request);
  const show = (value: number, currency = request.currency) => exactMoney(value, currency);
  const less = (value: number) => (value === 0 ? show(0) : `−${show(value)}`);
  const decided = estimate ? null : detail.tax_choice;
  const rate = saved && isPphType(saved.pphType) && saved.pphRate ? { type: saved.pphType, pct: saved.pphRate } : null;
  const withheld = estimate ? (rate ? suggestWithheld(money.net, rate.pct) : null) : decided?.withheld_amount ?? null;
  const taxRow = estimate
    ? { key: 'tax', label: rate ? t('amounts.estimatedTax', 'Estimated {{type}}, {{rate}}%', { type: taxType[rate.type], rate: formatNumberExact(rate.pct) }) : t('amounts.withheld', 'Withheld tax'), value: withheld === null ? t('amounts.notKnown', 'Not known yet') : less(withheld) }
    : decided ? { key: 'tax', label: decided.withheld_type ? t('amounts.taxOfType', '{{type}} withheld', { type: taxType[decided.withheld_type] }) : t('amounts.withheld', 'Withheld tax'), value: less(decided.withheld_amount ?? 0) } : null;
  const paidAmount = show(minus(money.total, withheld ?? 0));
  // On a phone the estimate starts with the invoice total, and the page shows no total above it.
  const left = estimate && narrow ? [
    { key: 'total', label: t('amounts.total', 'Invoice total'), value: show(money.total), lead: true },
    ...(taxRow ? [taxRow] : []),
    { key: 'paid', label: t('amounts.estimatedPaid', 'Estimated payment'), value: paidAmount },
  ] : [
    { key: 'net', label: t('amounts.net', 'Before tax'), value: show(money.net) },
    { key: 'vat', label: t('amounts.vat', 'VAT'), value: show(money.tax) },
    ...(taxRow ? [taxRow] : []),
    { key: 'paid', label: estimate ? t('amounts.estimatedPaid', 'Estimated payment') : t('amounts.paid', 'Paid to supplier'), value: paidAmount, total: true },
  ];
  const right = order && [
    { key: 'order', label: t('amounts.order', 'Order'), value: order.approved_total === null ? t('amounts.noApproved', 'Not approved yet') : show(order.approved_total, order.currency) },
    { key: 'received', label: t('amounts.received', 'Already received'), value: show(order.received_value, order.currency) },
    { key: 'billed', label: t('amounts.billed', 'Billed before'), value: show(order.billed_total, order.currency) },
    ...(unbilled || narrow ? [{ key: 'unbilled', label: t('amounts.unbilled', 'Received, not billed yet'), value: show(Math.max(0, minus(order.received_value, order.billed_total)), order.currency) }] : []),
    ...(order.approved_total === null ? [] : [{ key: 'left', label: t('amounts.left', 'Left on the order after this'), value: show(minus(minus(order.approved_total, order.billed_total), order.this_request), order.currency), total: true }]),
  ];
  const note = estimate ? (rate ? t('amounts.estimateNote', 'The tax is computed from the supplier rate. Finance confirms it at the payment.') : t('amounts.unknownNote', 'This supplier has no rate. Finance chooses the tax at the payment.'))
    : order ? t('amounts.beforeTaxNote', 'The order and the receipts are counted before tax.') : null;
  return (
    <RecordSection title={t('amounts.title', 'What will be paid')} data-testid="pay-amounts">
      <div className="grid gap-4">
        <div className={right ? 'grid gap-x-8 gap-y-6 sm:grid-cols-2' : 'grid sm:max-w-sm'}>
          <Figures rows={left} />
          {right && <Figures rows={right} />}
        </div>
        {decided && <p className="text-control text-muted-foreground">{t('amounts.chosenBy', 'Withheld tax chosen by {{name}}, {{date}}', { name: decided.by_name ?? noName, date: formatDay(decided.at) })}</p>}
        {note && <p className="text-control text-muted-foreground">{note}</p>}
      </div>
    </RecordSection>
  );
};
