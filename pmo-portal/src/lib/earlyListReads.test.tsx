import { waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';

const reads = vi.hoisted(() => ({ health: vi.fn(), switchRead: vi.fn(), incidents: vi.fn(), reports: vi.fn(), crews: vi.fn(), meetings: vi.fn(), meetingCount: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  incident: { listPage: reads.incidents },
  dailySiteReport: { list: reads.reports },
  meeting: { listPage: reads.meetings, count: reads.meetingCount },
} }));
vi.mock('@/src/lib/repositories/crews', () => ({ crewRepository: { list: reads.crews } }));
vi.mock('@/src/lib/repositories/projectMoney', () => ({ listProjectHealth: reads.health }));
vi.mock('@/src/lib/repositories/orgSwitches', () => ({ orgSwitchRepository: { read: reads.switchRead } }));
vi.mock('@/src/lib/repositories/projects', () => ({ sessionProjectReads: { list: async () => [] } }));
vi.mock('@/src/lib/repositories/dashboard', () => ({ sessionDashboardReads: { executive: async () => ({}) } }));
vi.mock('@/src/lib/db/homeNeeds', () => ({ readHomeNeeds: async () => ({}) }));
vi.mock('./homeFigureReads', () => ({ orgContextRead: () => ({ queryKey: ['fx-context', 'org-1'], queryFn: async () => ({}) }), companyFigureReads: () => [] }));
vi.mock('@/src/lib/supabase/client', () => ({ createSessionReadClient: () => ({}) }));

import { prefetchPrimaryRoute } from './earlyPrimaryRead';
import { INCIDENTS_PAGE_SIZE } from './db/incidentsPageSize';
import { incidentsPageQuery } from './routeQueries/projectArea';
import { orgSwitchKey } from './routeQueries/useOrgSwitch';
import { projectListHealthQuery } from './routeQueries/projectListHealth';
import { crewsKey, meetingsCountQuery, meetingsPagesQuery, siteReportsListQuery } from './routeQueries/listFirstReads';

const token = `${btoa('{}')}.${btoa(JSON.stringify({ sub: 'user-1' }))}.x`;
const identity = { userId: 'user-1', orgId: 'org-1', role: 'Admin' as const, profileRole: 'Admin' as const, token, invitePending: false, isCurrent: () => true };
const fresh = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45000 } } });
  client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { incidents: true }, states: {} });
  return client;
};

describe('list pages start their first read with the navigation', () => {
  it('incidents: the first page, then the page finds it under the same key', async () => {
    reads.incidents.mockReset().mockResolvedValue({ rows: [], total: 0 });
    const client = fresh();
    prefetchPrimaryRoute(client, '/incidents', identity);
    await waitFor(() => expect(reads.incidents).toHaveBeenCalledWith({ page: 1, pageSize: INCIDENTS_PAGE_SIZE }));
    await client.fetchQuery(incidentsPageQuery('org-1', { page: 1, pageSize: INCIDENTS_PAGE_SIZE }));
    expect(reads.incidents).toHaveBeenCalledTimes(1);
  });
  it('incidents: a filtered address or a switched-off feature starts nothing', async () => {
    reads.incidents.mockReset().mockResolvedValue({});
    const client = fresh();
    prefetchPrimaryRoute(client, '/incidents?status=Open', identity);
    const off = new QueryClient();
    off.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { incidents: false }, states: {} });
    prefetchPrimaryRoute(off, '/incidents', identity);
    await new Promise((r) => setTimeout(r, 30));
    expect(reads.incidents).not.toHaveBeenCalled();
  });
  it('daily reports: the first page under the list key', async () => {
    reads.reports.mockReset().mockResolvedValue({ rows: [], hasMore: false });
    const client = fresh();
    prefetchPrimaryRoute(client, '/site-reports', identity);
    await waitFor(() => expect(reads.reports).toHaveBeenCalledWith({}, 0));
    await client.fetchQuery(siteReportsListQuery('org-1', {}, 0));
    expect(reads.reports).toHaveBeenCalledTimes(1);
    reads.reports.mockClear();
    prefetchPrimaryRoute(fresh(), '/site-reports?crew=c1', identity);
    await new Promise((r) => setTimeout(r, 30));
    expect(reads.reports).not.toHaveBeenCalled();
  });
  it('crews: the crew list under the hook key, only on the default view', async () => {
    reads.crews.mockReset().mockResolvedValue([]);
    const client = fresh();
    prefetchPrimaryRoute(client, '/crews', identity);
    await waitFor(() => expect(reads.crews).toHaveBeenCalledTimes(1));
    expect(client.getQueryState(crewsKey('org-1'))).toBeDefined();
    reads.crews.mockClear();
    prefetchPrimaryRoute(fresh(), '/crews?view=roster', identity);
    await new Promise((r) => setTimeout(r, 30));
    expect(reads.crews).not.toHaveBeenCalled();
  });
  it('meetings: the first page and the count under the hook keys', async () => {
    reads.meetings.mockReset().mockResolvedValue({ rows: [], hasMore: false });
    reads.meetingCount.mockReset().mockResolvedValue(0);
    const client = fresh();
    prefetchPrimaryRoute(client, '/meetings', identity);
    await waitFor(() => expect(reads.meetings).toHaveBeenCalledWith(undefined, 0));
    await waitFor(() => expect(client.getQueryState(meetingsCountQuery('org-1').queryKey)?.status).toBe('success'));
    expect(client.getQueryState(meetingsPagesQuery('org-1').queryKey)).toBeDefined();
    prefetchPrimaryRoute(fresh(), '/meetings?q=x', identity);
    await new Promise((r) => setTimeout(r, 30));
    expect(reads.meetings).toHaveBeenCalledTimes(1);
  });
  it('projects: the risk flags start with the list, under the page hook key', async () => {
    reads.health.mockReset().mockResolvedValue({});
    const client = fresh();
    prefetchPrimaryRoute(client, '/projects', { ...identity, builtInRoleKey: null });
    await waitFor(() => expect(reads.health).toHaveBeenCalledTimes(1));
    await client.fetchQuery(projectListHealthQuery('org-1', 'user-1', 'Admin', null));
    expect(reads.health).toHaveBeenCalledTimes(1);
  });
  it('home: the company home reads the management views switch with its figures', async () => {
    reads.switchRead.mockReset().mockResolvedValue(true);
    const client = fresh();
    prefetchPrimaryRoute(client, '/', identity);
    await waitFor(() => expect(reads.switchRead).toHaveBeenCalledWith('managementViews'));
    expect(client.getQueryState(orgSwitchKey('org-1', 'managementViews'))).toBeDefined();
  });
  it('home: an Engineer home does not read it', async () => {
    reads.switchRead.mockReset().mockResolvedValue(true);
    prefetchPrimaryRoute(fresh(), '/', { ...identity, role: 'Engineer', profileRole: 'Engineer' });
    await new Promise((r) => setTimeout(r, 30));
    expect(reads.switchRead).not.toHaveBeenCalled();
  });
});
