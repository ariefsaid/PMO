import type { QueryClient } from '@tanstack/react-query';
import { repositories, type ProjectMoneyRead } from '@/src/lib/repositories';
import type { ProjectDeliverySummary } from '@/src/lib/db/milestones';
import { readCachedProjectRows } from '@/src/hooks/cachedProjectRows';

/** Who is looking. The database answers by person and role, so both reads carry them in their keys. */
export interface ProjectRowsViewer { orgId: string | undefined; userId: string | undefined; role: string | undefined; builtInRole: string | null | undefined }

export const PROJECT_LIST_PAGE_SIZE = 50;

interface ReadContext { signal: AbortSignal; client: QueryClient }

/** The Projects list's schedule figures for the rows on screen. */
export const projectsDeliverySummaryQuery = ({ orgId, userId, role, builtInRole }: ProjectRowsViewer, ids: string[]) => {
  const stableIds = [...new Set(ids)].sort();
  const queryKey = ['projects-delivery', 'summary', orgId, userId, role, builtInRole, stableIds.join(',')] as const;
  return {
    queryKey,
    queryFn: ({ signal, client }: ReadContext): Promise<Record<string, ProjectDeliverySummary>> =>
      readCachedProjectRows(client, ['projects-delivery', 'summary', orgId, 'row-cache', userId, role, builtInRole], stableIds,
        (missing) => repositories.milestone.deliverySummaryForProjects(missing, signal), { refetch: client.getQueryData(queryKey) !== undefined, signal }),
    staleTime: 15_000,
  };
};

/** The Projects list's money figures for the rows on screen: one collection read per visible project set. */
export const projectsMoneyCollectionQuery = ({ orgId, userId, role, builtInRole }: ProjectRowsViewer, ids: string[]) => {
  const stableIds = [...new Set(ids)].sort();
  // A changed viewer never meets another viewer's cached figures; without a user id (no session) the organisation key stands alone.
  const queryKey = ['projects-money', orgId, ...(userId ? ['collection', userId, role, builtInRole] : []), stableIds.join(',')];
  return {
    queryKey,
    queryFn: ({ signal, client }: ReadContext): Promise<Record<string, ProjectMoneyRead>> =>
      readCachedProjectRows(client, ['projects-money', orgId, 'row-cache', userId, role, builtInRole], stableIds, async (missing) => {
        const chunks: string[][] = [];
        for (let start = 0; start < missing.length; start += 500) chunks.push(missing.slice(start, start + 500));
        const results = await Promise.all(chunks.map((chunk) => repositories.projectMoney.collection(chunk, signal)));
        return Object.assign({}, ...results);
      }, { refetch: client.getQueryData(queryKey) !== undefined, signal }),
    staleTime: 15_000,
  };
};
