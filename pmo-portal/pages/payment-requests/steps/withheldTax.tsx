import React from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields';
import { cn } from '@/src/components/shadcn/cn';
import { formatNumberExact } from '@/src/lib/format';
import { exactMoney } from './stepModel';
import { ChoiceGroup } from './stepParts';
import { useStepWords } from './stepWords';
import type { WithheldChoice, WithheldTax } from './useWithheldTax';

/** The chooser "None, PPh 23, PPh 4(2)" with the amount beside it. */
export const WithheldTaxFields: React.FC<{ tax: WithheldTax; net: number; currency: string; id: string; disabled?: boolean; /** At a payment the supplier's rate stands under the choice before anything is chosen, and a missing amount is an error. */ atPayment?: boolean; amountAtEnd?: boolean }> = ({ tax, net, currency, id, disabled, atPayment = false, amountAtEnd = false }) => {
  const { t } = useTranslation('paymentRequestsSteps');
  const { taxType } = useStepWords();
  const { choice, rate } = tax;
  const noRate = t('tax.noRate', 'Fill in the amount. This supplier has no rate for it yet.');
  const pct = rate ? formatNumberExact(rate.pct) : '';
  return (
    <div className={cn('flex flex-wrap items-start gap-x-6 gap-y-4', amountAtEnd && 'justify-between')}>
      <ChoiceGroup<WithheldChoice> label={t('tax.type', 'Withheld tax')} required value={choice} onChange={tax.choose} disabled={disabled}
        helper={atPayment && rate && choice === null ? t('tax.hint', 'Supplier rate: {{type}}, {{rate}}%, {{amount}}', { type: taxType[rate.type], rate: pct, amount: exactMoney(rate.amount, currency) }) : undefined}
        options={[{ value: 'none', label: t('tax.none', 'None') }, { value: 'pph23', label: taxType.pph23 }, { value: 'pph4_2', label: taxType.pph4_2 }]} />
      {choice !== null && choice !== 'none' && (
        <div className="w-full sm:w-[200px]">
          <NumberField id={id} label={t('tax.amount', 'Withheld amount')} required localeAware prefix={currency} value={tax.draft} onChange={tax.setDraft} disabled={disabled}
            helper={rate?.type === choice ? amountAtEnd ? undefined : t('tax.fromRate', '{{rate}}% of {{amount}}, supplier rate', { rate: pct, amount: exactMoney(net, currency) }) : noRate}
            error={tax.missing === 'above' ? t('tax.above', 'The withheld tax cannot be more than the invoice.') : atPayment && rate?.type !== choice && tax.missing === 'amount' ? noRate : undefined} />
        </div>)}
    </div>
  );
};
