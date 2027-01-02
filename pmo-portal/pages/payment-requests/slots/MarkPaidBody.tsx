import React from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { ProcurementDetail } from '@/src/lib/db/procurementLifecycle';
import { formatCurrency } from '@/src/lib/format';
import { markPaidAmount } from '@/src/lib/procurement/procurementMoney';
import { paidStepTaxKey, usePaidStepTaxes, useStepReason } from '../steps/stepEntry';

/** The text of the Paid confirmation. It names what the supplier receives after the tax chosen in `TaxChooser` below it. Host: `useProcurementDecision`. */
export const MarkPaidBody: React.FC<{ purchase: ProcurementDetail }> = ({ purchase }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const reason = useStepReason(paidStepTaxKey(purchase.id));
  const chosen = usePaidStepTaxes(purchase.invoices.map((bill) => bill.id));
  if (reason !== null) return <>{t('pay.amountAfterTax', 'Choose the withheld tax. It decides the amount that the supplier receives.')}</>;
  return (
    <Trans
      i18nKey="procurementDetail.confirm.markPaidBody"
      ns="common"
      defaults="Record {{amount}} as paid? This records payment evidence; it does not transfer funds."
      values={{ amount: formatCurrency(markPaidAmount(purchase, (billId) => chosen.get(billId)), purchase.currency) }}
    />
  );
};
