import { useMutation, useQueryClient, type UseMutationResult, type UseQueryResult } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { useEffectiveRole } from '@/src/auth/impersonation';
import { usePermission } from '@/src/auth/usePermission';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';
import { workOrderCostCategoryRepository } from '@/src/lib/repositories/workOrderCostCategories';
import type {
  WorkOrderCostCategory,
  WorkOrderCostCategoryInput,
  WorkOrderCostCategoryVersion,
} from '@/src/lib/repositories/workOrderCostCategories';

/** Org-scoped query root: the effective cache key is `[root, orgId]`. */
export const WORK_ORDER_COST_CATEGORIES_KEY = ['work-order-cost-categories'] as const;

export const workOrderCostCategoriesKey = (orgId: string | undefined) =>
  [...WORK_ORDER_COST_CATEGORIES_KEY, orgId] as const;

/** The live categories a picker may offer; archived rows stay history only. */
export function liveWorkOrderCostCategories(rows: readonly WorkOrderCostCategory[]): WorkOrderCostCategory[] {
  return rows.filter((row) => row.archived_at === null);
}

/** The archived categories, for a history view only. */
export function archivedWorkOrderCostCategories(rows: readonly WorkOrderCostCategory[]): WorkOrderCostCategory[] {
  return rows.filter((row) => row.archived_at !== null);
}

/**
 * Every category of the signed-in organisation, live and archived. `enabled` is the caller's own
 * extra gate; the read also waits for the org id so tenants never share a cache entry.
 */
export function useWorkOrderCostCategories(enabled = true): UseQueryResult<WorkOrderCostCategory[]> {
  return useOrgQuery<WorkOrderCostCategory[]>(
    [...WORK_ORDER_COST_CATEGORIES_KEY],
    () => workOrderCostCategoryRepository.list(),
    { enabled, staleness: 'live' },
  );
}

/** Live categories only — the picker view. Archived rows are excluded here, never deleted. */
export function useLiveWorkOrderCostCategories(enabled = true): UseQueryResult<WorkOrderCostCategory[]> {
  return useOrgQuery<WorkOrderCostCategory[], WorkOrderCostCategory[]>(
    [...WORK_ORDER_COST_CATEGORIES_KEY],
    () => workOrderCostCategoryRepository.list(),
    { enabled, staleness: 'live', select: liveWorkOrderCostCategories },
  );
}

export interface WorkOrderCostCategoryMutations {
  create: UseMutationResult<WorkOrderCostCategory, unknown, WorkOrderCostCategoryInput>;
  rename: UseMutationResult<WorkOrderCostCategory, unknown, { current: WorkOrderCostCategoryVersion; name: string }>;
  archive: UseMutationResult<WorkOrderCostCategory, unknown, WorkOrderCostCategoryVersion>;
  restore: UseMutationResult<WorkOrderCostCategory, unknown, WorkOrderCostCategoryVersion>;
  setArchived: UseMutationResult<WorkOrderCostCategory, unknown, { current: WorkOrderCostCategoryVersion; archived: boolean }>;
}

/**
 * Admin catalogue writes. Every successful write invalidates only this organisation's catalogue
 * read; a refused or stale write refreshes nothing, so a stale snapshot can never be replayed
 * with a silently fetched version. Mutations never retry.
 */
export function useWorkOrderCostCategoryMutations(): WorkOrderCostCategoryMutations {
  const qc = useQueryClient();
  const orgId = useAuth().currentUser?.org_id;
  const refresh = () => {
    if (!orgId) return Promise.resolve();
    return qc.invalidateQueries({ queryKey: workOrderCostCategoriesKey(orgId) });
  };
  const options = { retry: false as const, onSuccess: refresh };

  return {
    create: useMutation({
      mutationFn: (input: WorkOrderCostCategoryInput) => workOrderCostCategoryRepository.create(input),
      ...options,
    }),
    rename: useMutation({
      mutationFn: ({ current, name }: { current: WorkOrderCostCategoryVersion; name: string }) =>
        workOrderCostCategoryRepository.rename(current, name),
      ...options,
    }),
    archive: useMutation({
      mutationFn: (current: WorkOrderCostCategoryVersion) => workOrderCostCategoryRepository.archive(current),
      ...options,
    }),
    restore: useMutation({
      mutationFn: (current: WorkOrderCostCategoryVersion) => workOrderCostCategoryRepository.restore(current),
      ...options,
    }),
    setArchived: useMutation({
      mutationFn: ({ current, archived }: { current: WorkOrderCostCategoryVersion; archived: boolean }) =>
        workOrderCostCategoryRepository.setArchived(current, archived),
      ...options,
    }),
  };
}

/** Policy gate for the catalogue's Admin write controls (mirrors DB: active non-light Admin). */
export function useCanManageWorkOrderCostCategories(): boolean {
  const may = usePermission();
  const { currentUser } = useAuth();
  const { realRole, effectiveRole } = useEffectiveRole();
  return may('create', 'costCategory', {
    activeMember: currentUser?.status === 'active',
    // View-as is view-only (ADR-0008): an Admin viewing as another role cannot write.
    record: { viewOnly: effectiveRole !== realRole },
  });
}
