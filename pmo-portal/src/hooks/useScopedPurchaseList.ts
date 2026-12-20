import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';

/** The first server page establishes scope and totals; the remainder is read after the first paint. */
export function useScopedPurchaseList(enabled: boolean) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const first = useQuery({
    queryKey: ['procurements', orgId, 'scoped-first', userId],
    queryFn: () => repositories.procurement.scopedPage(),
    enabled: enabled && Boolean(orgId && userId),
    retry: false,
  });
  const [startedAt, setStartedAt] = useState(0);
  useEffect(() => {
    if (!first.data || first.data.rows.length === first.data.filteredTotal) return;
    let second: number | undefined;
    const firstFrame = requestAnimationFrame(() => { second = requestAnimationFrame(() => setStartedAt(first.dataUpdatedAt)); });
    return () => { cancelAnimationFrame(firstFrame); if (second !== undefined) cancelAnimationFrame(second); };
  }, [first.data, first.dataUpdatedAt]);
  const needsMore = Boolean(first.data && first.data.rows.length < first.data.filteredTotal);
  const remaining = useQuery({
    queryKey: ['procurements', orgId, 'scoped-remainder', userId, first.dataUpdatedAt],
    queryFn: () => repositories.procurement.scopedRemainder(first.data!, {}),
    enabled: enabled && needsMore && startedAt === first.dataUpdatedAt,
    retry: false,
  });
  const complete = Boolean(first.data && (!needsMore || remaining.data));
  const data = useMemo(() => complete && first.data ? [...first.data.rows, ...(remaining.data ?? [])] : undefined, [complete, first.data, remaining.data]);
  return {
    first: first.data, data,
    isPending: first.isPending || (needsMore && !remaining.isError && !remaining.data),
    isError: first.isError || (needsMore && remaining.isError),
    refetch: () => first.refetch(),
  };
}
