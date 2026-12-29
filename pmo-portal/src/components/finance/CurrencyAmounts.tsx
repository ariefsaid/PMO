import React from 'react';
import { formatTableMoney } from '@/src/lib/format';
import type { CurrencyTotals } from '@/src/lib/finance/financePosition';

/** One table cell's balances when they are in several currencies: one line each, never added together. Integer cents. */
export const CurrencyAmounts: React.FC<{ cents: CurrencyTotals }> = ({ cents }) => (
  <>{Object.entries(cents).map(([currency, amount]) => <span key={currency} className="block">{formatTableMoney(amount / 100, currency)}</span>)}</>
);
