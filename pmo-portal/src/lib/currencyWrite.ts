import { AppError } from '@/src/lib/appError';

/** ISO 4217 codes the runtime knows. An empty list (a runtime without Intl.supportedValuesOf) falls back to the shape check alone. */
let iso: Set<string> | null = null;
export function isSupportedCurrency(code: string): boolean {
  if (!/^[A-Z]{3}$/.test(code)) return false;
  iso ??= new Set((Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('currency') ?? []);
  return iso.size === 0 || iso.has(code);
}
export const supportedCurrencies = (): string[] => { isSupportedCurrency('IDR'); return [...(iso ?? [])].sort(); };

/**
 * The write boundary the screens rely on (#3561 #3562 #3563): a new amount's currency must be a real ISO code, and a stored amount fits
 * the column (numeric(14,2) would round silently). Refuses before any request; the database keeps its own shape checks behind it.
 * Which currency a document may use is NOT decided here: no rule is represented at the write boundary (see the private handback).
 */
export function assertWritableCurrency(code: unknown, detail = 'currency-unsupported'): asserts code is string {
  if (typeof code !== 'string' || !isSupportedCurrency(code)) throw new AppError('The currency is not a supported currency code', '22023', detail);
}
export function assertAmountFitsColumn(amount: number | string, detail = 'amount-invalid'): void {
  const text = typeof amount === 'number' ? String(amount) : amount;
  if (!/^\d{1,12}(\.\d{1,2})?$/.test(text.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, ''))) throw new AppError('The amount must be zero or more with at most 2 decimals', '22023', detail);
}
