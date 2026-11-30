import React from 'react';
import { ImprestRequesterRoutesContext, useImprestRequesterRoutes } from '@/src/hooks/useImprest';
import type { ImprestRouteAsk } from '@/src/lib/db/imprest';

/** N9 — reads every waiting line's route on the site-cash page in one call; each RequesterRouteNote below takes its row from it. */
export const RequesterRoutesScope: React.FC<{ asks: readonly ImprestRouteAsk[]; children: React.ReactNode }> = ({ asks, children }) => {
  const batch = useImprestRequesterRoutes(asks);
  return <ImprestRequesterRoutesContext.Provider value={batch}>{children}</ImprestRequesterRoutesContext.Provider>;
};
