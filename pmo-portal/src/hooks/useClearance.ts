import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { clearanceRepository } from '@/src/lib/repositories/clearance';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

// Its own module: the rail reads the switch on every signed-in screen (#3534).
export { useClearanceMenuOn } from './useClearanceMenuOn';
import type { ClearanceItemInput, ClearanceStateInput } from '@/src/lib/repositories/clearance';

/** Cleared-for-site checklist (#2707) over the repository seam; every key carries org_id (tenant scope). */
const KEY = 'clearance';

export function useClearanceItems(on = true) {
  return useOrgQuery([KEY, 'items'], () => clearanceRepository.items(), { enabled: on });
}
/**
 * The list's two batch reads for the people on the page (#2800, #3757): their summary rows, and their due rows with the
 * database's overdue answer. `personIds` is undefined until the page of people is known. A person opened from the list
 * takes their rows from these answers, so opening a person adds no second read.
 */
export function useClearanceSummary(personIds: readonly string[] | undefined) {
  return useOrgQuery([KEY, 'summary', 'people', personIds], () => clearanceRepository.summary(personIds!), { enabled: Boolean(personIds?.length) });
}
export function useClearanceDue(personIds: readonly string[] | undefined) {
  return useOrgQuery([KEY, 'due', 'people', personIds], () => clearanceRepository.due(personIds!), { enabled: Boolean(personIds?.length) });
}

/**
 * One person's summary row and due rows (the person's own page): two one-person reads, or none when the list already holds
 * the person's rows. `on` is the organisation switch: while it is off nothing is fetched.
 */
function usePersonSlice<T extends { person_id?: string; personId?: string }>(tail: 'summary' | 'due', personId: string, on: boolean, read: () => Promise<T[]>) {
  const orgId = useAuth().currentUser?.org_id;
  const qc = useQueryClient();
  const page = () => qc.getQueryCache().findAll({ queryKey: [KEY, orgId, tail, 'people'], predicate: (q) => q.state.data !== undefined && (q.queryKey[4] as string[]).includes(personId) })
    .sort((x, y) => y.state.dataUpdatedAt - x.state.dataUpdatedAt)[0]?.state;
  return useQuery({
    queryKey: [KEY, orgId, tail, 'person', personId],
    queryFn: read,
    enabled: Boolean(orgId && personId && on),
    initialData: () => (page()?.data as T[] | undefined)?.filter((r) => (r.person_id ?? r.personId) === personId),
    initialDataUpdatedAt: () => page()?.dataUpdatedAt,
  });
}
export function usePersonClearanceSummary(personId: string, on = true) {
  return usePersonSlice('summary', personId, on, () => clearanceRepository.summary([personId]));
}
export function usePersonClearanceDue(personId: string, on = true) {
  return usePersonSlice('due', personId, on, () => clearanceRepository.due([personId]));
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
