import { keepPreviousData, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { repositories } from '@/src/lib/repositories';
import type { DailySalesFilter, DailySalesPageAnswer, DailySalesTotalsParams } from '@/src/lib/dailySales/contract';

/**
 * Daily sales reads (#3953): two server reads, one page of rows and one set of totals, both keyed by organisation
 * (FR-QRY-002). The page is a keyset page, so page n needs the cursor that page n-1 returned. A person who lands on
 * page 3 (Back, a reload, a shared address) walks the earlier pages once, and each is cached for the next step.
 */
const root = (orgId: string | undefined) => ['daily-sales', orgId] as const;
export const dailySalesKeys = {
  root,
  totals: (orgId: string | undefined, params: DailySalesTotalsParams) => [...root(orgId), 'totals', params] as const,
  page: (orgId: string | undefined, filter: DailySalesFilter, size: number, index: number) => [...root(orgId), 'page', filter, size, index] as const,
};

/** The totals do not depend on the view, so a click on a status never reads them again. */
export const totalsParamsOf = ({ status: _status, no_rate: _noRate, ...rest }: DailySalesFilter): DailySalesTotalsParams => rest;

export function useDailySalesTotals(filter: DailySalesFilter) {
  const orgId = useOrgId();
  const params = totalsParamsOf(filter);
  return useQuery({
    queryKey: dailySalesKeys.totals(orgId, params),
    queryFn: () => repositories.dailySiteReport.salesTotals(params),
    enabled: Boolean(orgId),
    placeholderData: keepPreviousData,
  });
}

function pageQuery(qc: QueryClient, orgId: string | undefined, filter: DailySalesFilter, size: number, index: number) {
  return {
    queryKey: dailySalesKeys.page(orgId, filter, size, index),
    queryFn: async (): Promise<DailySalesPageAnswer> => {
      if (index === 0) return repositories.dailySiteReport.salesPage({ ...filter, limit: size });
      const before = await qc.ensureQueryData(pageQuery(qc, orgId, filter, size, index - 1));
      // The address names a page past the end (a stale link): the answer is an empty page, not an error.
      if (!before.next_cursor) return { ...before, rows: [], next_cursor: null, days: [] };
      return repositories.dailySiteReport.salesPage({ ...filter, cursor: before.next_cursor, limit: size });
    },
  };
}

export function useDailySalesPage(filter: DailySalesFilter, size: number, index: number) {
  const orgId = useOrgId();
  const qc = useQueryClient();
  return useQuery({ ...pageQuery(qc, orgId, filter, size, index), enabled: Boolean(orgId), placeholderData: keepPreviousData });
}
