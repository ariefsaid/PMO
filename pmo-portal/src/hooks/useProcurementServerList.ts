import { useCallback } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { repositories } from '@/src/lib/repositories';
import type { ProcurementListFilters, ProcurementListSort } from '@/src/lib/db/procurementList';

/**
 * PERF-1130: the company procurement list, computed on the server (migration 2877). Keys sit under
 * `['procurements', orgId]`, so every procurement invalidation refetches them.
 */
export function useProcurementListFigures(filters: ProcurementListFilters, enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['procurements', orgId, 'server-figures', filters],
    queryFn: () => repositories.procurement.listFigures(filters),
    enabled: enabled && Boolean(orgId),
    // A filter change keeps the last figures on screen until the new ones arrive (no count flicker).
    placeholderData: keepPreviousData,
  });
}

/** One page of the table. */
export function useProcurementListPage(
  filters: ProcurementListFilters & { categoryLabels?: Record<string, string> },
  sort: ProcurementListSort | undefined,
  offset: number,
  limit: number,
  enabled = true,
) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['procurements', orgId, 'server-page', filters, sort ?? null, offset, limit],
    queryFn: () => repositories.procurement.listPage(filters, sort, offset, limit),
    enabled: enabled && Boolean(orgId),
    placeholderData: keepPreviousData,
  });
}

/** Every matching row of the page's own set, read only while a view needs them all (Board, Grouped). */
export function useProcurementListAll(filters: ProcurementListFilters, enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['procurements', orgId, 'server-all', filters],
    queryFn: () => repositories.procurement.listPage({ ...filters, scope: 'page' }, undefined, 0, null),
    enabled: enabled && Boolean(orgId),
  });
}

/** Reads matching rows on demand (Export, select-all): `limit` null = every matching row. */
export function useProcurementListLoader() {
  return useCallback(
    (filters: Parameters<typeof repositories.procurement.listPage>[0], sort?: ProcurementListSort, offset = 0, limit: number | null = null) =>
      repositories.procurement.listPage(filters, sort, offset, limit),
    [],
  );
}

/** One row by id, inside the table's role scope whatever the filters (a shared `?open=` link). */
export function useProcurementListRow(id: string | null, enabled: boolean) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['procurements', orgId, 'server-open', id],
    queryFn: async () => (await repositories.procurement.listPage({ id: id as string }, undefined, 0, 1)).rows[0] ?? null,
    enabled: enabled && Boolean(orgId && id),
  });
}
