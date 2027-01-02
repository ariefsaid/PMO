import { useTranslation } from 'react-i18next';
import { useFastTrackBills, usePaymentRequests } from '@/src/hooks/useProcurementRecords';
import { useOrgToday } from '@/src/hooks/useOrgToday';
import type { PayableFacts, PaymentListLine } from '@/src/lib/paymentRequests/contract';

/** What a list, its picker and its phone cards say about one bill or claim. */
const DAY_MS = 86_400_000;
/** "10 days": whole days since the invoice date, in the organisation's day. */
export function useLineAge(): (line: Pick<PayableFacts, 'invoice_date'>) => string {
  const { t } = useTranslation('paymentLists');
  const today = useOrgToday();
  return (line) => (line.invoice_date ? t('days', { count: Math.max(0, Math.round((Date.parse(today) - Date.parse(line.invoice_date.slice(0, 10))) / DAY_MS)) }) : '');
}

/** How the request of a line was handled. `estimated`: a fast track bill without a confirmed tax, so its amount is an estimate. */
export interface LineFlags { urgent: boolean; fast: boolean; estimated: boolean }

/** One read for all fast track bills and one for all urgent requests, never one for each line. */
export function useLineFlags(lines: readonly PaymentListLine[]): (line: PaymentListLine) => LineFlags {
  const bills = useFastTrackBills(lines.some((line) => line.source_kind === 'bill'));
  const urgent = usePaymentRequests({ handling: 'urgent', status: 'approved' }, lines.some((line) => line.request_id !== null));
  const confirmed = new Map((bills.data ?? []).map((bill) => [bill.invoice_id, bill.tax_confirmed]));
  const urgentIds = new Set((urgent.data?.pages ?? []).flatMap((page) => page.rows).map((request) => request.id));
  return (line) => ({ urgent: line.request_id !== null && urgentIds.has(line.request_id), fast: confirmed.has(line.source_id), estimated: confirmed.get(line.source_id) === false });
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
