import { useState } from 'react';
import { useVendorTaxDefault } from '@/src/hooks/useVendorTaxDefault';
import { formatMoneyInputValue, parseMoneyInputAtScale } from '@/src/lib/format';
import type { WithheldTaxType } from '@/src/lib/paymentRequests/contract';
import { isPphType, suggestWithheld } from '@/src/lib/vendorWithholding';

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
  const [typed, setDraft] = useState<string | null>(null);
  const rate = saved && isPphType(saved.pphType) && saved.pphRate ? { type: saved.pphType, pct: saved.pphRate, amount: suggestWithheld(net, saved.pphRate) } : null;
  const choose = (next: WithheldChoice) => {
    setChoice(next);
    setDraft(null);
  };
  // The rate can arrive after the choice: it fills the amount until the person types one.
  const draft = typed ?? (rate && rate.type === choice ? formatMoneyInputValue(rate.amount) : '');
  const amount = draft.trim() === '' ? null : parseMoneyInputAtScale(draft, 2);
  const missing = choice === null ? 'choice' : choice === 'none' ? null : amount === null || amount <= 0 ? 'amount' : amount > limit ? 'above' : null;
  const value = missing !== null || choice === null ? null : choice === 'none' ? { type: null, amount: 0 } : { type: choice, amount: amount as number };
  return { choice, draft, setDraft, choose, rate, value, missing };
}
