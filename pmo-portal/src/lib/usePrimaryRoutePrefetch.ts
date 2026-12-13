import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { DataRouter, RouterState } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { useAuth } from '@/src/auth/useAuth';
import { isLightAccount } from '@/src/auth/lightAccount';
import { subscribeHidePrices } from './priceReadPath';
import { prefetchPrimaryRoute } from './earlyPrimaryRead';

export function usePrimaryRoutePrefetch(router: DataRouter | null, role: Role | null, initialOnly = false): void {
  const auth = useAuth();
  const client = useQueryClient();
  const latest = useRef({ auth, role });
  latest.current = { auth, role };
  const initialStarted = useRef<string | null>(null);
  const user = auth.currentUser;
  const session = auth.session;
  const userId = user?.id;
  const orgId = user?.org_id;
  const profileRole = user?.role;
  const builtInRoleKey = user?.built_in_role;
  const token = session?.access_token;
  const invitePending = session?.user?.user_metadata?.invite_pending === true;
  const lightAccount = isLightAccount(user);

  useEffect(() => {
    if (!router || !userId || !orgId || !profileRole || !token || auth.loading || auth.profileError || session?.user.id !== userId || invitePending) {
      if (!session) initialStarted.current = null;
      return;
    }
    const identity = {
      userId, orgId, token, role, profileRole, builtInRoleKey, invitePending, lightAccount,
      isCurrent: () => {
        const current = latest.current;
        return !current.auth.loading && !current.auth.profileError
          && current.auth.currentUser?.id === userId && current.auth.currentUser.org_id === orgId && current.auth.currentUser.role === profileRole && current.auth.currentUser.built_in_role === builtInRoleKey
          && current.auth.session?.user.id === userId && current.auth.session.access_token === token
          && current.auth.session.user.user_metadata?.invite_pending !== true
          && current.role === role;
      },
    };
    const start = ({ navigation, location }: RouterState) => {
      const next = navigation.location ?? location;
      prefetchPrimaryRoute(client, next.pathname + next.search, identity);
    };
    const identityKey = JSON.stringify([userId, orgId, token, role, profileRole, builtInRoleKey]);
    if (!initialOnly || initialStarted.current !== identityKey) {
      initialStarted.current = identityKey;
      start(router.state);
    }
    const unsubscribeRouter = initialOnly ? undefined : router.subscribe(start);
    const unsubscribeFeatures = client.getQueryCache().subscribe((event) => {
      const key = event.query.queryKey;
      if (event.type === 'updated' && event.action.type === 'success'
        && ((key[0] === 'orgFeatures' && key[1] === 'own' && key[2] === orgId)
          || ((key[0] === 'may-order-purchases' || key[0] === 'purchase-case-read') && key[1] === orgId))) start(router.state);
    });
    const unsubscribePrices = subscribeHidePrices(() => start(router.state));
    return () => { unsubscribeRouter?.(); unsubscribeFeatures(); unsubscribePrices(); };
  }, [router, client, userId, orgId, profileRole, builtInRoleKey, token, role, invitePending, lightAccount, auth.loading, auth.profileError, session, initialOnly]);
}
