import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useOrgId } from '@/src/hooks/useOrgId';
import { dailyProfitRepository } from '@/src/lib/repositories/dailyProfit';
import type { DailyProfitFilter, DailyProfitListFilter } from '@/src/lib/dailyProfit/contract';

/**
 * Daily profit reads, keyed by organisation. The page answer holds every day of its period, so the chart, the figures and the
 * export read it again from the cache. The day, the changes and the left-out list wait until their panel opens (`enabled`).
 */
const root = (orgId: string | undefined) => ['daily-profit', orgId] as const;
export const dailyProfitKeys = {
  root,
  page: (orgId: string | undefined, filter: DailyProfitFilter) => [...root(orgId), 'page', filter] as const,
  projects: (orgId: string | undefined, filter: DailyProfitListFilter) => [...root(orgId), 'projects', filter] as const,
  day: (orgId: string | undefined, projectId: string, date: string) => [...root(orgId), 'day', projectId, date] as const,
  changes: (orgId: string | undefined, filter: DailyProfitFilter) => [...root(orgId), 'changes', filter] as const,
  leftOut: (orgId: string | undefined, from: string, to: string) => [...root(orgId), 'left-out', from, to] as const,
};

/** Without a project there is nothing to ask. */
export function useDailyProfitPage(filter: DailyProfitFilter, enabled = true) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: dailyProfitKeys.page(orgId, filter),
    queryFn: () => dailyProfitRepository.page(filter),
    enabled: Boolean(orgId && filter.projectId) && enabled,
    // The earlier period stays on screen while the next one loads, but never the figures of another project.
    placeholderData: (previous, query) => ((query?.queryKey[3] as DailyProfitFilter | undefined)?.projectId === filter.projectId ? previous : undefined),
  });
}

export function useDailyProfitProjects(filter: DailyProfitListFilter, enabled = true) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: dailyProfitKeys.projects(orgId, filter),
    queryFn: () => dailyProfitRepository.projects(filter),
    enabled: Boolean(orgId) && enabled,
    placeholderData: keepPreviousData,
  });
}

export function useDailyProfitDay(projectId: string, date: string, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: dailyProfitKeys.day(orgId, projectId, date),
    queryFn: () => dailyProfitRepository.day(projectId, date),
    enabled: Boolean(orgId && projectId && date) && enabled,
  });
}

export function useDailyProfitChanges(filter: DailyProfitFilter, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: dailyProfitKeys.changes(orgId, filter),
    queryFn: () => dailyProfitRepository.changes(filter),
    enabled: Boolean(orgId && filter.projectId) && enabled,
  });
}

export function useLeftOut(from: string, to: string, enabled: boolean) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: dailyProfitKeys.leftOut(orgId, from, to),
    queryFn: () => dailyProfitRepository.leftOut(from, to),
    enabled: Boolean(orgId) && enabled,
  });
}
