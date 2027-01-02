import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NumberField } from '@/src/components/blocks/fields';
import { cn } from '@/src/components/shadcn/cn';
import { useVendorTaxDefault } from '@/src/hooks/useVendorTaxDefault';
import { formatMoneyInputValue, formatNumberExact, parseMoneyInputAtScale } from '@/src/lib/format';
import type { WithheldTaxType } from '@/src/lib/paymentRequests/contract';
import { isPphType, suggestWithheld } from '@/src/lib/vendorWithholding';
import { exactMoney } from './stepModel';
import { ChoiceGroup } from './stepParts';
import { useStepWords } from './stepWords';

export type WithheldChoice = 'none' | WithheldTaxType;

export interface WithheldTax {
  choice: WithheldChoice | null;
  draft: string;
  setDraft: (draft: string) => void;
  choose: (choice: WithheldChoice) => void;
  /** The supplier's own type and percentage, or null. */
  rate: { type: WithheldTaxType; pct: number; amount: number } | null;
  /** What to send: null while it is not complete. */
  value: { type: WithheldTaxType | null; amount: number } | null;
  missing: 'choice' | 'amount' | 'above' | null;
}

/**
 * The withheld tax a person chooses: nothing at the start. The supplier's rate fills in the amount for its own tax type only.
 * `limit` is the invoice amount that the database compares the tax with.
 */
export function useWithheldTax({ net, limit, supplierId }: { net: number; limit: number; supplierId: string | null }): WithheldTax {
  const saved = useVendorTaxDefault(supplierId);
  const [choice, setChoice] = useState<WithheldChoice | null>(null);
  const [draft, setDraft] = useState('');
  const rate = saved && isPphType(saved.pphType) && saved.pphRate ? { type: saved.pphType, pct: saved.pphRate, amount: suggestWithheld(net, saved.pphRate) } : null;
  const choose = (next: WithheldChoice) => {
    setChoice(next);
    setDraft(rate?.type === next ? formatMoneyInputValue(rate.amount) : '');
  };
  const amount = draft.trim() === '' ? null : parseMoneyInputAtScale(draft, 2);
  const missing = choice === null ? 'choice' : choice === 'none' ? null : amount === null || amount <= 0 ? 'amount' : amount > limit ? 'above' : null;
  const value = missing !== null || choice === null ? null : choice === 'none' ? { type: null, amount: 0 } : { type: choice, amount: amount as number };
  return { choice, draft, setDraft, choose, rate, value, missing };
}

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
