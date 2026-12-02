import { SESSION_QUERY_OPTIONS } from '@/src/lib/queryPolicies';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import type { SavedListViewInput, SavedListViewPatch, SavedListViewRow } from '@/src/lib/db/savedListViews';
import { useAuth } from '@/src/auth/useAuth';
import { withTimeout } from '@/src/lib/withTimeout';

/**
 * One list's saved views for the signed-in person (#3280), over the repository seam (ADR-0017).
 * queryKey includes org_id AND the list key, so the cache is tenant- and list-scoped (no
 * cross-tenant or cross-list bleed); disabled until both resolve. RLS supplies the owner wall —
 * the pills read only the caller's own views.
 */
export function useSavedListViews(listKey: string | undefined, enabled = true) {
  const { currentUser } = useAuth();
  const orgId = currentUser?.org_id;
  return useQuery<SavedListViewRow[]>({
    queryKey: ['saved_list_views', orgId, listKey],
    ...SESSION_QUERY_OPTIONS,
    queryFn: () => repositories.savedListView.list(listKey!),
    enabled: Boolean(orgId && listKey) && enabled,
  });
}

export interface UpdateSavedListViewArgs {
  id: string;
  patch: SavedListViewPatch;
}

/**
 * Save / update (rename or re-save) / delete mutations over the repository seam. Each
 * invalidates the `['saved_list_views']` family on settle so every open list's pills refetch.
 * Each `mutationFn` is raced against the shared `withTimeout` deadline (UI-freeze hardening) so
 * a stalled request settles as an ordinary `classifyMutationError`-recognized failure; errors
 * propagate as `AppError` (code preserved) for the caller to classify.
 */
export function useSavedListViewMutations() {
  const qc = useQueryClient();
  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['saved_list_views'] });
  };

  const save = useMutation({
    mutationFn: (input: SavedListViewInput) =>
      withTimeout(repositories.savedListView.create(input)),
    // ⚑ onSettled, NOT onSuccess: on a TIMEOUT the outcome is UNKNOWN — refetching the truth
    // either way keeps the pills self-correcting; it never reports the write as succeeded.
    onSettled: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: UpdateSavedListViewArgs) =>
      withTimeout(repositories.savedListView.update(id, patch)),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      withTimeout(repositories.savedListView.delete(id)),
    onSettled: invalidate,
  });

  return { save, update, remove };
}
