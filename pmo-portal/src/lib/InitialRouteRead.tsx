import type { DataRouter } from 'react-router';
import { useAuth } from '@/src/auth/useAuth';
import { usePriceVisibilitySync } from '@/src/hooks/useHidePrices';
import { usePrimaryRoutePrefetch } from './usePrimaryRoutePrefetch';

/** The address the app was opened on, in the shape the prefetch reads; the real router loads with the routed app. */
const openedAddress = {
  get state() { return { navigation: { location: undefined }, location: window.location }; },
} as unknown as DataRouter;

/**
 * Starts the opened page's own reads as soon as the person is known, while the routed app and the page's code still
 * download. The price answer goes first, because every purchase read waits for it.
 */
export function InitialRouteRead() {
  usePriceVisibilitySync();
  usePrimaryRoutePrefetch(openedAddress, useAuth().role, true);
  return null;
}
