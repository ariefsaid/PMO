import { useMutation, useQueryClient } from '@tanstack/react-query';
import { clearanceRepository } from '@/src/lib/repositories/clearance';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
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
