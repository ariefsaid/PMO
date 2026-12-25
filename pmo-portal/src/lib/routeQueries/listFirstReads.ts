import { repositories } from '@/src/lib/repositories';
import type { MeetingListParams } from '@/src/lib/db/meetings';
import type { DsrListFilter } from '@/src/lib/db/dailySiteReports';

type MeetingPage = Awaited<ReturnType<typeof repositories.meeting.listPage>>;

/** The first read of four list pages. The early read and the page hook share these keys. */
export const siteReportsListQuery = (orgId: string | undefined, filter: DsrListFilter, page: number) => ({
  queryKey: ['daily-site-reports', orgId, 'list', filter, page] as const,
  queryFn: () => repositories.dailySiteReport.list(filter, page),
});

export const crewsKey = (orgId: string | undefined) => ['crews', orgId] as const;

const meetingScope = (params?: MeetingListParams) => [params?.projectId ?? 'all', params?.search ?? '', params?.includeArchived ? 'archived' : 'active'] as const;
export const meetingsPagesQuery = (orgId: string | undefined, params?: MeetingListParams) => ({
  queryKey: ['meetings-pages', orgId, ...meetingScope(params)] as const,
  queryFn: ({ pageParam }: { pageParam: number }) => repositories.meeting.listPage(params, pageParam),
  initialPageParam: 0,
  getNextPageParam: (lastPage: MeetingPage, pages: MeetingPage[]) => lastPage.hasMore
    ? pages.reduce((loaded, page) => loaded + page.rows.length, 0)
    : undefined,
});
export const meetingsCountQuery = (orgId: string | undefined, params?: MeetingListParams) => ({
  queryKey: ['meetings-count', orgId, ...meetingScope(params)] as const,
  queryFn: async () => {
    try {
      return await repositories.meeting.count(params);
    } catch {
      return undefined;
    }
  },
});
