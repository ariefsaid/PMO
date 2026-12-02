import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import { useEffect, useLayoutEffect, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useExternalDomainOwnership } from './useExternalDomainOwnership';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import {
  setTaskOwnership,
  setProjectBindings,
  clearOwnershipCache,
  isOwnershipCacheSynced,
  subscribeOwnershipCache,
  routeDomainWrite,
  taskRouteState,
} from '@/src/lib/adapterSeam/ownershipCache';
import type { RevenueMode } from './useRevenueMode';

/**
 * ADR-0056 — seeds the ADR-0056 module-level ownership cache load-on-auth. Mounted ONCE in the
 * top-level authenticated shell (Shell in App.tsx). The read starts once the opening screen's own
 * data has settled (`gated`, the shell's AfterFirstData gate) — a write routed before that fails
 * closed to 'pmo', as it does on a cold cache. On a successful `useExternalDomainOwnership()`
 * resolve, calls `setTaskOwnership(data)`; while loading/absent (cold start, or a query error) and
 * on unmount (sign-out — this hook lives only inside the authenticated shell), calls
 * `clearOwnershipCache()` so `routeTaskWrite()` stays fail-closed to `'pmo'` until re-seeded.
 */
export function useOwnershipCacheSync(gated = true): void {
  const { currentUser } = useAuth();
  const { data: ownership, isError: ownershipError } = useExternalDomainOwnership(gated);
  const orgId = currentUser?.org_id;
  const { data: projectBindings, isError: bindingsError } = useQuery({
    queryKey: ['integrations', 'project-bindings', orgId],
    ...SESSION_QUERY_OPTIONS,
    queryFn: () => repositories.integrations.listProjectBindings(orgId!),
    enabled: Boolean(orgId) && gated,
  });

  useLayoutEffect(() => {
    if (orgId && ownership && projectBindings && !ownershipError && !bindingsError) {
      setTaskOwnership(ownership);
      setProjectBindings(projectBindings.map(({ project_id, external_tier }) => ({
        projectId: project_id,
        externalTier: external_tier,
      })));
    } else {
      clearOwnershipCache();
    }
  }, [orgId, ownership, projectBindings, ownershipError, bindingsError]);

  // Own-org-only, session-scoped: clear on unmount so a later session (sign-out → sign-in as a
  // different org) never inherits a stale map, even for the instant before the next fetch resolves.
  useEffect(() => {
    return () => clearOwnershipCache();
  }, []);
}

/**
 * #913 review — the cache-sync readiness signal: true once the module cache the repository routes
 * writes by is seeded (ownership AND project bindings resolved, above). A surface that derives its
 * mode from the ownership query must hold its action until this flips: while false,
 * `routeDomainWrite` fails closed to 'pmo' no matter what the query already says, so acting on the
 * query alone can point an ERP-intended write at the native RPC (`erp-owns-revenue`).
 */
export function useOwnershipCacheSynced(): boolean {
  return useSyncExternalStore(subscribeOwnershipCache, isOwnershipCacheSynced);
}

/** True only when the synced repository route agrees with the query-derived mode for revenue. */
export function useRevenueRouteReady(mode: RevenueMode | undefined): boolean {
  const synced = useOwnershipCacheSynced();
  if (!synced || mode === undefined) return false;
  return (mode === 'erp') === (routeDomainWrite('revenue') === 'external');
}

/** Subscribe to the actual per-project route, including binding changes after loading. */
export function useTaskRouteState(projectId: string) {
  return useSyncExternalStore(subscribeOwnershipCache, () => taskRouteState(projectId));
}
