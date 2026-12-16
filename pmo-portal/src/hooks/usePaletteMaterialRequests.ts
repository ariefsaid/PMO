import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useOrgId } from '@/src/hooks/useOrgId';
import { MATERIAL_REQUEST_QUERY_ROOT } from '@/src/hooks/useMaterialRequests';
import { materialRequestRepository } from '@/src/lib/repositories/materialRequests';
import type { PaletteItem } from '@/src/components/shell/CommandPalette';

const MIN_LENGTH = 2;

/**
 * #3591: command search finds material requests by request number, work order number or work order title.
 * Uses the Material requests page's own server search (first page, RLS-scoped, no price is read), so a
 * request on a later page is still found and a role sees only the requests its access allows.
 */
export function usePaletteMaterialRequests(query: string, opts: { enabled: boolean; navigate: (path: string) => void }) {
  const { t } = useTranslation(['commandSearch', 'common']);
  const orgId = useOrgId();
  const { navigate } = opts;
  const search = query.trim();
  const result = useQuery({
    queryKey: [MATERIAL_REQUEST_QUERY_ROOT, orgId, 'palette', search.toLowerCase()],
    queryFn: () => materialRequestRepository.page({ search }, 1),
    enabled: opts.enabled && Boolean(orgId) && search.length >= MIN_LENGTH,
    retry: false,
  });
  const type = t('commandSearch:recordMaterialRequest', 'Material request');
  const items = useMemo<PaletteItem[]>(() => (result.data?.rows ?? []).map((row) => {
    const workOrder = [row.workOrder?.wo_number, row.workOrder?.title].filter(Boolean).join(' ');
    const codes = [row.number, row.workOrder?.wo_number].filter((code): code is string => Boolean(code));
    return {
      id: `material-requests:${row.id}`,
      group: 'Records',
      title: row.number,
      sub: workOrder ? t('common:shell.palette.uxs40.recordContext', '{{type}} · {{context}}', { type, context: workOrder }) : type,
      code: row.number,
      codeTokens: codes,
      searchCodes: codes,
      icon: 'file',
      run: () => navigate(`/material-requests/${encodeURIComponent(row.id)}`),
    };
  }), [result.data, navigate, type, t]);
  return { items, isFetching: result.isFetching, isError: result.isError, refetch: result.refetch };
}
