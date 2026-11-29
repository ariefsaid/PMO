import { useEffect, useSyncExternalStore } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { hidePricesRepository } from '@/src/lib/repositories/hidePrices';
import { useAuth } from '@/src/auth/useAuth';
import { retireRestoredPrices } from '@/src/lib/queryPersistence';
import { arePricesHidden, getPriceVisibility, setHidePricesActive, setPricesHidden, subscribeHidePrices } from '@/src/lib/priceReadPath';

/** #2699: the organisation setting; only a confirmed off answer selects ordinary reads. */
export const HIDE_PRICES_ENABLED_KEY = 'org-hide-prices-enabled';
export const MAY_SEE_PRICES_KEY = 'may-see-prices';

export function useHidePricesEnabled() {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery({
    queryKey: [HIDE_PRICES_ENABLED_KEY, orgId],
    queryFn: () => hidePricesRepository.getEnabled(),
    enabled: Boolean(orgId),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

/**
 * Mounted once in the app shell. Reads the setting and the caller's own answer from the database, and points the price-bearing
 * reads at the masked views while the organisation hides prices. Drops cached lists when the read path changes.
 */
export function usePriceVisibilitySync(): void {
  const qc = useQueryClient();
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const enabled = useHidePricesEnabled();
  const may = useQuery({
    queryKey: [MAY_SEE_PRICES_KEY, orgId, currentUser?.id],
    queryFn: () => hidePricesRepository.getMaySee(),
    enabled: Boolean(orgId) && enabled.data === true,
    staleTime: 5 * 60_000,
    retry: false,
  });
  const active = enabled.isError ? true : enabled.data ?? null;
  const callerReady = active === false || enabled.isError || may.isSuccess || may.isError;
  const hidden = active !== false && (enabled.isError || may.data !== true);
  useEffect(() => {
    if (active === null) { setPricesHidden(true, false); return; }
    const previous = getPriceVisibility();
    setPricesHidden(hidden, callerReady);
    // A device copy written while this person could see prices is not drawn once they no longer may.
    if (callerReady) retireRestoredPrices(qc, hidden);
    if (previous !== active) {
      setHidePricesActive(active);
      if (previous !== null) void qc.resetQueries({ predicate: (q) => q.queryKey[0] !== HIDE_PRICES_ENABLED_KEY && q.queryKey[0] !== MAY_SEE_PRICES_KEY });
    }
  }, [orgId, active, hidden, callerReady, qc]);
  useEffect(() => () => { setHidePricesActive(null); setPricesHidden(true, false); }, [orgId]);
}

/** Should price columns, fields and totals be drawn? The server confirms either the setting is off or the caller may see prices.
 *  Reads a store set by `usePriceVisibilitySync`, so it needs no provider (screens and their tests render without one). */
export function useMaySeePrices(): boolean {
  return !useSyncExternalStore(subscribeHidePrices, arePricesHidden, () => false);
}
