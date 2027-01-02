import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useAuth } from '@/src/auth/useAuth';
import { peopleListQuery } from '@/src/lib/routeQueries/adminReads';
import type { PersonInput } from '@/src/lib/db/people';
import { monthEnd, monthStart } from '@/src/lib/reports/months';

import type { PeopleListStatus, PeoplePage } from '@/src/lib/db/people';

/** The People register (#2542 follow-up) over the repository seam; keys carry org_id (tenant scope) and the
 *  staff-status view (#2703), so Active, Former staff and All cache separately.
 *
 *  This is the WHOLE register — for the reads that need completeness (the people import matches by code). The
 *  register SCREEN reads one page at a time (`usePeoplePage`): see #3257. */
export function usePeople(status: PeopleListStatus = 'active', enabled = true) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    ...peopleListQuery(orgId, status),
    enabled: enabled && Boolean(orgId),
  });
}

/**
 * ONE server page of the People register (#3257). The key carries every criterion (staff view, page, page
 * size, search) plus org_id, so a page/search/filter change is its own cache entry and a tenant switch can
 * never serve another org's page. `keepPreviousData` keeps the page on screen while the next one loads (no
 * blank-table flash); the total comes from the server's exact count, never from the page length.
 */
export function usePeoplePage(input: { status: PeopleListStatus; page: number; pageSize: number; search?: string }) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery<PeoplePage>({
    queryKey: ['people', orgId, 'page', input.status, input.page, input.pageSize, input.search ?? ''],
    queryFn: () => repositories.people.listPage(input),
    enabled: Boolean(orgId),
    placeholderData: keepPreviousData,
  });
}

/**
 * The register page holding one person, so a person just added is SHOWN instead of landing on a page the
 * Admin never sees. Resolved on demand (a HEAD count), never while the register is being browsed.
 */
export function locatePersonPage(input: { id: string; code: string; pageSize: number }): Promise<number> {
  return repositories.people.pageOf(input);
}

/** Create, edit and mark as left; each refreshes the register, the person record and the expiry views. */
export function usePeopleMutations() {
  const qc = useQueryClient();
  const repo = repositories.people;
  // The save waits for the register and the person record. The expiry views refresh on their own.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['document-expiry'] });
    return qc.invalidateQueries({ queryKey: ['people'] });
  };
  const create = useMutation({ mutationFn: (v: PersonInput) => repo.create(v), onSuccess: refresh });
  const update = useMutation({ mutationFn: (v: { id: string; input: PersonInput & { code: string }; opened?: Partial<PersonInput> }) => repo.update(v.id, v.input, v.opened), onSuccess: refresh });
  const markLeft = useMutation({ mutationFn: (v: { id: string; leftOn: string }) => repo.markLeft(v.id, v.leftOn), onSuccess: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['crews'] }), qc.invalidateQueries({ queryKey: ['crew-members'] }), qc.invalidateQueries({ queryKey: ['crew-workers'] })]) });
  return { create, update, markLeft };
}

const homeProjectKey = (orgId: string | undefined, personId: string) => ['people-home-project', orgId, personId] as const;

/** The home projects of one person, newest start first. */
export function usePersonHomeProjects(personId: string) {
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: homeProjectKey(orgId, personId),
    queryFn: () => repositories.people.listHomeProjects(personId),
    enabled: Boolean(orgId && personId),
  });
}

/** Move a person, or cancel a move that has not started. The save waits for the history on the record only. */
export function usePersonHomeProjectMutations(personId: string) {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['daily-profit'] });
    return qc.invalidateQueries({ queryKey: homeProjectKey(orgId, personId) });
  };
  return {
    save: useMutation({ mutationFn: (v: { projectId: string; startsOn: string }) => repositories.people.saveHomeProject({ personId, ...v }), onSuccess: refresh }),
    cancel: useMutation({ mutationFn: (id: string) => repositories.people.cancelHomeProject(id), onSuccess: refresh }),
  };
}

/** The people no daily cost counts in the month of `today`, the period the left-out list opens with. It sits under the daily profit key, so a new home project counts again. */
export function usePeopleLeftOut(today: string, enabled: boolean) {
  const from = monthStart(today);
  const to = monthEnd(from);
  const orgId = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['daily-profit', orgId, 'left-out-people', from, to],
    queryFn: () => repositories.people.leftOut(from, to),
    enabled: enabled && Boolean(orgId),
  });
}
