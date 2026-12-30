import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { PaletteItem } from '@/src/components/shell/CommandPalette';
import { useAuth } from '@/src/auth/useAuth';
import { deliveryRecordSearchRepository, type DeliveryHit } from '@/src/lib/repositories/deliveryRecordSearch';
import { REFERENCE_QUERY_MAX_LENGTH, REFERENCE_QUERY_MIN_LENGTH } from './useReferenceRecordSearch';

/**
 * Work orders and material requests for the palette (#3591), searched on the server for the typed text. Each type is its own
 * query, so one never waits for the other, and a type the caller may not open (`false`) sends no request.
 */
export function useDeliveryRecordSearch(
  query: string,
  navigate: (path: string) => void,
  opts: { enabled: boolean; workOrders: boolean; materialRequests: boolean },
) {
  const { t } = useTranslation(['common', 'materialRequests']);
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  const userId = currentUser?.id;
  const text = query.trim().toLowerCase();
  const enabled = opts.enabled && Boolean(orgId && userId)
    && text.length >= REFERENCE_QUERY_MIN_LENGTH && text.length <= REFERENCE_QUERY_MAX_LENGTH;

  const workOrders = useQuery({
    queryKey: ['palette-search', 'work-orders', orgId, userId, text],
    queryFn: () => deliveryRecordSearchRepository.workOrders(text),
    enabled: enabled && opts.workOrders,
    retry: false,
    staleTime: 0,
  });
  const materialRequests = useQuery({
    queryKey: ['palette-search', 'material-requests', orgId, userId, text],
    queryFn: () => deliveryRecordSearchRepository.materialRequests(text),
    enabled: enabled && opts.materialRequests,
    retry: false,
    staleTime: 0,
  });

  // A disabled query still returns cached rows, so an unavailable type is left out here too.
  const workOrderHits = enabled && opts.workOrders ? workOrders.data?.items : undefined;
  const materialRequestHits = enabled && opts.materialRequests ? materialRequests.data?.items : undefined;
  const items = useMemo<PaletteItem[]>(() => {
    const row = (kind: string, path: string, sub: string, icon: PaletteItem['icon']) => (hit: DeliveryHit): PaletteItem => {
      const codes = hit.number ? [hit.number] : undefined;
      return {
        id: `${kind}:${hit.id}`, group: 'Records', title: hit.title, sub,
        code: hit.number ?? undefined, codeTokens: codes, searchCodes: codes, icon, run: () => navigate(`${path}/${hit.id}`),
      };
    };
    return [
      ...(workOrderHits ?? []).map(row('workOrders', '/work-orders', t('terms.clientWorkOrder', 'Work order'), 'doc')),
      ...(materialRequestHits ?? []).map(row('materialRequests', '/material-requests', t('materialRequests:recordName', 'Material request'), 'file')),
    ];
  }, [workOrderHits, materialRequestHits, navigate, t]);

  const searches = [workOrders, materialRequests];
  return {
    items,
    isFetching: searches.some((search) => search.isFetching),
    isError: enabled && searches.some((search) => search.isError),
    hasMore: Boolean((workOrderHits && workOrders.data?.hasMore) || (materialRequestHits && materialRequests.data?.hasMore)),
    refetch: () => {
      for (const search of searches) if (search.isError && !search.isFetching) void search.refetch({ cancelRefetch: false });
    },
  };
}
