import { useTranslation } from 'react-i18next';
import { useFastTrackBills } from '@/src/hooks/useProcurementRecords';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import type { FastTrackBill, PayableFacts, PaymentListLine } from '@/src/lib/paymentRequests/contract';

/** What a list, its picker and its phone cards say about one bill or claim. */
const DAY_MS = 86_400_000;
/** "10 days": whole days since the invoice date, in the organisation's day. */
export function useLineAge(): (line: Pick<PayableFacts, 'invoice_date'>) => string {
  const { t } = useTranslation('paymentLists');
  const today = useOrgToday();
  return (line) => (line.invoice_date ? t('days', { count: Math.max(0, Math.round((Date.parse(today) - Date.parse(line.invoice_date.slice(0, 10))) / DAY_MS)) }) : '');
}

/** The fast track bills that have no confirmed tax. */
export const estimatedBills = (bills: readonly FastTrackBill[] | undefined): ReadonlySet<string> => new Set((bills ?? []).filter((bill) => !bill.tax_confirmed).map((bill) => bill.invoice_id));

/** The bills of this list that came by the fast track and have no confirmed tax: their amount is an estimate. */
export function useEstimatedBills(lines: readonly PaymentListLine[]): ReadonlySet<string> {
  const bills = useFastTrackBills(lines.some((line) => line.source_kind === 'bill'));
  return estimatedBills(bills.data);
}

/**
 * "Supplier · PR-12", or "Person · Expense claim". When more bills of one purchase stand in the same rows, each shows its own invoice
 * number, because the purchase number would be the same on each.
 */
export function useLineParty(rows: readonly PayableFacts[]): (line: PayableFacts) => string {
  const { t } = useTranslation('paymentLists');
  const bills = new Map<string, number>();
  for (const { procurement_id: purchase } of rows) if (purchase) bills.set(purchase, (bills.get(purchase) ?? 0) + 1);
  return (line) => {
    const shared = (bills.get(line.procurement_id ?? '') ?? 0) > 1;
    const number = line.source_kind === 'claim' ? t('claim') : (shared && line.invoice_number) || line.request_number || line.procurement_code || line.invoice_number;
    return [line.payee_name, number].filter(Boolean).join(' · ');
  };
}
