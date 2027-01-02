import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { useProcurementDetail } from '@/src/hooks/useProcurementDetail';
import { orderReceivingRepository } from '@/src/lib/repositories/orderReceiving';
import { threeWayMatchRepository } from '@/src/lib/repositories/threeWayMatch';

/**
 * What was received of each ordered item of a purchase, by item id; an item that is absent was not received. Where the organisation counts
 * goods in order receiving, that read answers, because it knows the reversed receipts. Otherwise it is the sum of the live receipts.
 */
export function useReceivedQuantities(procurementId: string) {
  const purchase = useProcurementDetail(procurementId, { lean: true });
  const receipts = (purchase.data?.receipts ?? []).filter((receipt) => receipt.erp_docstatus !== 2 && !receipt.erp_cancelled_at).map((receipt) => receipt.id);
  const orderId = purchase.data?.purchase_orders[0]?.id ?? null;
  const quantities = useOrgQuery(['purchase-received-quantities', procurementId, orderId, receipts], async () => {
    const counted = orderId ? await orderReceivingRepository.read(orderId) : null;
    if (counted?.purchaser) return new Map(counted.lines.map((line) => [line.id, Number(line.received ?? 0)]));
    const received = new Map<string, number>();
    for (const line of (await Promise.all(receipts.map((id) => threeWayMatchRepository.recordedLines('receipt', id)))).flat()) {
      received.set(line.itemId, (received.get(line.itemId) ?? 0) + Number(line.quantity));
    }
    return received;
  }, { enabled: purchase.data !== undefined });
  return {
    data: quantities.data, isError: purchase.isError || quantities.isError, isPending: purchase.isPending || quantities.isPending,
    refetch: () => { void purchase.refetch(); if (purchase.data) void quantities.refetch(); },
  };
}
