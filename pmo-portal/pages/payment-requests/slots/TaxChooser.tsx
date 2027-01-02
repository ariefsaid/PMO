import React, { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { usePermission } from '@/src/auth/usePermission';
import { Button } from '@/src/components/blocks/ActionButton';
import { cn } from '@/src/components/shadcn/cn';
import { useFastTrackBills, usePaymentRequestMutations } from '@/src/hooks/useProcurementRecords';
import { useProcurementDetail } from '@/src/hooks/useProcurementDetail';
import type { ProcurementDetail, ProcurementInvoiceRow } from '@/src/lib/db/procurementLifecycle';
import type { WithheldTaxType } from '@/src/lib/paymentRequests/contract';
import { formatDay } from '@/src/lib/format';
import { billUnpaidWithTax } from '@/src/lib/procurement/procurementMoney';
import { paymentTaxKey, useShareChosenTax, usePaymentBill, useStepEntry } from '../steps/stepEntry';
import { exactMoney } from '../steps/stepModel';
import { Figures, StepNotice } from '../steps/stepParts';
import { useStepWords } from '../steps/stepWords';
import { useWithheldTax } from '../steps/useWithheldTax';
import { WithheldTaxFields } from '../steps/withheldTax';

export interface TaxChooserProps {
  procurementId: string;
  /** Null while the purchase has more than one bill: the payment form names the bill, and without a form every bill that needs a tax asks for it. */
  invoiceId: string | null;
  /** In a row of a payment list: the amount stands at the end, and the row itself says what the supplier receives. */
  inRow?: boolean;
}

/** The withheld tax of a fast track bill, chosen before its first payment (`setFirstPaymentTax`). Hosts: the payment form and the Paid confirmation of `pages/ProcurementDetails.tsx`. */
export const TaxChooser: React.FC<TaxChooserProps> = ({ procurementId, invoiceId, inRow = false }) => {
  const { data: purchase } = useProcurementDetail(procurementId);
  const requestBills = (purchase?.invoices ?? []).filter((bill) => bill.payment_request_id && !bill.voided_at);
  return purchase && requestBills.length > 0 ? <RequestBillTax purchase={purchase} requestBills={requestBills} invoiceId={invoiceId} inRow={inRow} /> : null;
};

const RequestBillTax: React.FC<{ purchase: ProcurementDetail; requestBills: ProcurementInvoiceRow[]; invoiceId: string | null; inRow: boolean }> = ({ purchase, requestBills, invoiceId, inRow }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const procurementId = purchase.id;
  const formBill = usePaymentBill(procurementId);
  const mayPay = usePermission()('pay', 'paymentList');
  const fast = useFastTrackBills(mayPay);
  // A tax that was saved here stays open until the payment is saved too, so the person can still correct it.
  const opened = useRef(new Set<string>());
  const named = formBill ?? invoiceId;
  const checking = mayPay && fast.isPending;
  useStepEntry(checking ? paymentTaxKey(procurementId) : null, 'read', checking ? { reason: t('pay.reading', 'Checking the tax of this invoice') } : null);

  if (checking) return null;
  const shown = named === null ? requestBills.filter((bill) => fast.data?.some((row) => row.invoice_id === bill.id && !row.tax_confirmed) || opened.current.has(bill.id)) : requestBills.filter((bill) => bill.id === named);
  const paidOf = (bill: ProcurementInvoiceRow) => {
    const total = billUnpaidWithTax(bill, purchase.invoices, []) ?? 0;
    return { total, paid: total - (billUnpaidWithTax(bill, purchase.invoices, purchase.payments) ?? 0) };
  };
  return (
    <div className={cn('flex flex-col gap-4 empty:hidden', !inRow && 'pb-3')}>
      {fast.isError && <StepNotice tone="warning" title={t('pay.readError', 'The tax of this invoice could not be read')} end={<Button variant="outline" size="sm" onClick={() => void fast.refetch()}>{t('pay.retry', 'Try again')}</Button>} />}
      {shown.map((bill) => {
        const { total, paid } = paidOf(bill);
        const row = fast.data?.find((other) => other.invoice_id === bill.id);
        const asks = paid === 0 && ((row && !row.tax_confirmed) || opened.current.has(bill.id));
        const props = { bill, total, currency: purchase.currency ?? '' };
        if (!asks) {
          // The first payment of a fast track bill records its tax. A bill of the normal steps does not say when its tax was decided.
          const first = row ? purchase.payments.filter((payment) => payment.invoice_id === bill.id && payment.date).map((payment) => payment.date!).sort()[0] : undefined;
          return <DecidedTax key={bill.id} {...props} paid={paid} recordedOn={paid > 0 ? first : undefined} />;
        }
        opened.current.add(bill.id);
        return <ChooseTax key={bill.id} {...props} procurementId={procurementId} supplierId={purchase.vendor_id} named={shown.length > 1} inRow={inRow} />;
      })}
    </div>
  );
};

interface BillTaxProps { bill: ProcurementInvoiceRow; total: number; currency: string }

const DecidedTax: React.FC<BillTaxProps & { paid: number; recordedOn?: string }> = ({ bill, total, paid, recordedOn, currency }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const withheld = Number(bill.withheld_amount ?? 0);
  return (
    <Figures rows={[
      ...(paid > 0 ? [] : [{ key: 'total', label: t('amounts.total', 'Invoice total'), value: exactMoney(total, currency) }]),
      { key: 'withheld', label: <WithheldLabel type={bill.withheld_pph_type as WithheldTaxType | null} />, value: <>{withheld > 0 ? `−${exactMoney(withheld, currency)}` : t('tax.none', 'None')}{recordedOn && <span className="text-muted-foreground"> {t('pay.recordedOn', 'recorded {{date}}', { date: formatDay(recordedOn) })}</span>}</> },
      ...(paid > 0 ? [{ key: 'paid', label: t('pay.alreadyPaid', 'Already paid'), value: exactMoney(paid, currency) }] : []),
      { key: 'left', label: paid > 0 ? t('pay.left', 'Left for the supplier') : t('amounts.paid', 'Paid to supplier'), value: exactMoney(Math.max(total - withheld - paid, 0), currency), total: true },
    ]} />
  );
};

const WithheldLabel: React.FC<{ type: WithheldTaxType | null }> = ({ type }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { taxType } = useStepWords();
  return <>{type ? t('pay.withheldType', 'Tax withheld, {{type}}', { type: taxType[type] }) : t('tax.type', 'Withheld tax')}</>;
};

const ChooseTax: React.FC<BillTaxProps & { procurementId: string; supplierId: string | null; named: boolean; inRow: boolean }> = ({ bill, total, currency, procurementId, supplierId, named, inRow }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { setFirstPaymentTax } = usePaymentRequestMutations();
  const limit = Number(bill.amount ?? 0);
  const net = bill.tax_treatment === 'inclusive' ? limit - Number(bill.tax_amount ?? 0) : limit;
  const tax = useWithheldTax({ net, limit, supplierId });
  const reasons = { choice: t('tax.chooseFirst', 'Choose the withheld tax'), amount: t('tax.fillFirst', 'Fill in the withheld amount'), above: t('pay.lowerTax', 'Lower the withheld tax') };
  useShareChosenTax(bill.id, tax.value?.amount ?? null);
  useStepEntry(paymentTaxKey(procurementId), bill.id, {
    reason: tax.missing && reasons[tax.missing],
    before: async () => { if (tax.value) await setFirstPaymentTax.mutateAsync({ invoiceId: bill.id, withheldType: tax.value.type, withheldAmount: tax.value.amount }); },
  });
  return (
    <div className="flex flex-col gap-4">
      {named && <p className="text-control font-semibold text-foreground">{bill.reference_number ?? bill.vi_number}</p>}
      <WithheldTaxFields tax={tax} net={net} currency={currency} id={`payment-tax-${bill.id}`} atPayment amountAtEnd={inRow} />
      {!inRow && tax.value && <Figures rows={[
        { key: 'total', label: t('amounts.total', 'Invoice total'), value: exactMoney(total, currency) },
        ...(tax.value.type ? [{ key: 'withheld', label: <WithheldLabel type={tax.value.type} />, value: `−${exactMoney(tax.value.amount, currency)}` }] : []),
        { key: 'left', label: t('amounts.paid', 'Paid to supplier'), value: exactMoney(Math.max(total - tax.value.amount, 0), currency), total: true },
      ]} />}
    </div>
  );
};
