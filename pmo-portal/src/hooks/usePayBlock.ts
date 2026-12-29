import { useMemo } from 'react';
import { usePermission } from '@/src/auth/usePermission';
import { noOtherBillHasLines, payBlock } from '@/src/lib/procurement/payBlock';
import { useBillMatches, useThreeWayMatchOn } from '@/src/hooks/useThreeWayMatch';

/**
 * #3864: why the pay buttons of a purchase waiting for payment are off, if they are. The one extra read is each live bill's
 * match, only while the match is on, the purchase is Vendor Invoiced and the person may read matches. It is the ledger's own
 * query (same key), so a visit to the Documents tab does not repeat it.
 */
export function usePayBlock(
  detail: { status: string; invoices?: readonly { id: string; voided_at?: string | null }[] } | undefined,
  mayOrderPurchases: boolean,
) {
  const may = usePermission();
  const canView = may('view', 'billMatch', { mayOrderPurchases });
  const waiting = detail?.status === 'Vendor Invoiced';
  const on = useThreeWayMatchOn(canView && waiting).on;
  const bills = useMemo(() => (detail?.invoices ?? []).filter((invoice) => !invoice.voided_at), [detail?.invoices]);
  const matches = useBillMatches(bills.map((bill) => bill.id), canView && waiting && on);
  const result = payBlock({
    status: detail?.status ?? '', matchOn: on, mayRead: canView, bills,
    matches: matches.map((query) => ({ data: query.data, isError: query.isError })),
  });
  const retry = () => { matches.forEach((query) => { if (query.isError) void query.refetch(); }); };
  return { ...result, retry, noOtherBillHasLines: (billId: string) => noOtherBillHasLines(billId, { bills, matches }) };
}
