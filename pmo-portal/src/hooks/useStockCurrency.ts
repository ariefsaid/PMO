import { usePermission } from '@/src/auth/usePermission';
import { useMaySeePrices } from '@/src/hooks/useHidePrices';
import { useOrgCurrency } from '@/src/hooks/useOrgCurrency';

/**
 * The currency of a stock screen's money. The database sends stock amounts only to rank 20 and above while prices are visible
 * (`stock_can_see_cost`), so any other reader has no figure to label and the currency read never starts.
 */
export function useStockCurrency(): string {
  const may = usePermission();
  return useOrgCurrency(useMaySeePrices() && may('create', 'stockItem'));
}
