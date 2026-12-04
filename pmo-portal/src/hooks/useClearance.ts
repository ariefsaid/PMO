import { useContext } from 'react';
import { QueryClient, QueryClientContext, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { AuthContext } from '@/src/auth/AuthContext';
import { clearanceRepository } from '@/src/lib/repositories/clearance';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { orgSwitchRepository } from '@/src/lib/repositories/orgSwitches';
import { orgSwitchKey } from '@/src/lib/routeQueries/useOrgSwitch';
import { SERVER_SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';

/** Shared chrome renders without a session or a query provider (tests, cold chrome): there it reads nothing. */
const IDLE_CLIENT = new QueryClient();

/**
 * Whether the clearance checklist is on, for the rail (#3275). Provider-safe like `useSafetyMenuOn`: the rail
 * renders before a session lands, so absence reads as off and nothing is fetched.
 */
export function useClearanceMenuOn(enabled = true): boolean {
  const qc = useContext(QueryClientContext);
  const orgId = useContext(AuthContext)?.currentUser?.org_id;
  return useQuery({
    queryKey: orgSwitchKey(orgId, 'clearance'),
    queryFn: () => orgSwitchRepository.read('clearance'),
    enabled: Boolean(orgId) && Boolean(qc) && enabled,
    ...SERVER_SESSION_QUERY_OPTIONS,
  }, qc ?? IDLE_CLIENT).data === true;
}
import type { ClearanceItemInput, ClearanceStateInput } from '@/src/lib/repositories/clearance';

/** Cleared-for-site checklist (#2707) over the repository seam; every key carries org_id (tenant scope). */
const KEY = 'clearance';

export function useClearanceItems() {
  return useOrgQuery([KEY, 'items'], () => clearanceRepository.items());
}
export function useClearanceSummary() {
  return useOrgQuery([KEY, 'summary'], () => clearanceRepository.summary());
}

/**
 * Per-(person, item) due day and the database's overdue answer, from ONE batch read (#2800). Both the people list's
 * count and the person's own checklist read this same key, so opening a person adds no second read. Gated like the
 * checklist read: while the organisation's switch is off nothing is fetched.
 */
export function useClearanceDue(on = true) {
  return useOrgQuery([KEY, 'due'], () => clearanceRepository.due(), { enabled: on });
}
/** `on` is the organisation switch: while it is off nothing is fetched. */
/**
 * One person's summary row and due rows (the person's own page): two one-person reads instead of the whole organisation's
 * batch. Opened from the people list, the list's batch is already cached and the person's rows are taken from it (no read).
 * `on` is the organisation switch: while it is off nothing is fetched.
 */
function usePersonSlice<T extends { person_id?: string; personId?: string }>(tail: 'summary' | 'due', personId: string, on: boolean, read: () => Promise<T[]>) {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  const batchKey = [KEY, orgId, tail];
  return useQuery({
    queryKey: [KEY, orgId, tail, 'person', personId],
    queryFn: read,
    enabled: Boolean(orgId && personId && on),
    initialData: () => qc.getQueryData<T[]>(batchKey)?.filter((r) => (r.person_id ?? r.personId) === personId),
    initialDataUpdatedAt: () => qc.getQueryState(batchKey)?.dataUpdatedAt,
  });
}
export function usePersonClearanceSummary(personId: string, on = true) {
  return usePersonSlice('summary', personId, on, () => clearanceRepository.summary(personId));
}
export function usePersonClearanceDue(personId: string, on = true) {
  return usePersonSlice('due', personId, on, () => clearanceRepository.due(personId));
}
export function usePersonChecklist(personId: string, on = true) {
  return useOrgQuery([KEY, 'checklist', personId], () => clearanceRepository.checklist(personId), { enabled: Boolean(personId && on) });
}

/** Item definition changes refresh the items, every checklist and the summary. */
export function useClearanceItemMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: [KEY] });
  const create = useMutation({ mutationFn: (v: ClearanceItemInput) => clearanceRepository.createItem(v), onSuccess: refresh });
  const update = useMutation({
    mutationFn: (v: { id: string; patch: Partial<ClearanceItemInput> & { archived_at?: string | null } }) => clearanceRepository.updateItem(v.id, v.patch),
    onSuccess: refresh,
  });
  return { create, update };
}
export function useClearanceStateMutations(personId: string) {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: [KEY] });
  const save = useMutation({ mutationFn: (v: { itemId: string; input: ClearanceStateInput }) => clearanceRepository.saveState(personId, v.itemId, v.input), onSuccess: refresh });
  /** Several items in one action: the same dates and note on each (#3159). */
  const saveMany = useMutation({ mutationFn: (v: { itemIds: string[]; input: ClearanceStateInput }) => clearanceRepository.saveStates(personId, v.itemIds, v.input), onSuccess: refresh });
  const clear = useMutation({ mutationFn: (itemId: string) => clearanceRepository.clearState(personId, itemId), onSuccess: refresh });
  /** The proof file (#3119): uploaded first, its path then saved on the item. */
  const upload = useMutation({ mutationFn: (file: File) => clearanceRepository.uploadFile(personId, file) });
  return { save, saveMany, clear, upload };
}
/** A short-lived link to an item's proof file. */
export const clearanceFileUrl = (path: string) => clearanceRepository.fileUrl(path);
