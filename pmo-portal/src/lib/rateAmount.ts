import { formatExactMoney } from '@/src/lib/format';
import { getNumberLocale } from '@/src/lib/locale/activeLocale';

/** A labour rate as money without empty cents; `code` shows the currency code. An amount that cannot be read stays as it is. */
export function formatRateAmount(amount: string, currency: string, code = false): string {
  return formatExactMoney(amount, currency, getNumberLocale(), { trimZeroFraction: true, ...(code ? { currencyDisplay: 'code' as const } : {}) }) ?? amount;
}
