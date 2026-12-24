import { useMutation, useQueryClient, type Query, type QueryClient } from '@tanstack/react-query';
import { equipmentPlanRepository as repo } from '@/src/lib/repositories/equipmentPlans';
import type { PlanCategoryInput, PlanSettings } from '@/src/lib/repositories/equipmentPlans';
import { useOrgId } from '@/src/hooks/useOrgId';
import { useOrgQuery } from '@/src/hooks/useOrgQuery';

/** The monthly equipment plan (#2700) over the repository seam. Keys carry org_id (tenant scope); every write refreshes the root. */
export const EQUIPMENT_PLAN_QUERY_ROOT = 'equipment-plans';

/** FR-EQP-001: whether the organisation turned the plan on. While loading or off, no plan affordance is shown. */
export function useEquipmentPlanSettings() {
  return useOrgQuery([EQUIPMENT_PLAN_QUERY_ROOT, 'settings'], () => repo.settings());
}

export function usePlanCategories() {
  return useOrgQuery([EQUIPMENT_PLAN_QUERY_ROOT, 'categories'], () => repo.categories());
}

export function usePlansForMonth(month: string, enabled: boolean) {
  return useOrgQuery([EQUIPMENT_PLAN_QUERY_ROOT, 'month', month], () => repo.plansForMonth(month), { enabled });
}

/** UX only: may the caller approve this Submitted plan. The database decides again on approve. */
export function useCanApprovePlan(planId: string | undefined, enabled: boolean) {
  return useOrgQuery([EQUIPMENT_PLAN_QUERY_ROOT, 'can-approve', planId], () => repo.canApprove(planId as string), { enabled: Boolean(planId) && enabled });
}

/** fix-waiting item 3 (1565): who a Submitted plan waits for, from the database's own route. DISPLAY ONLY — keyed by the
 * plan, so two plans never share a route, and asked only while the plan is waiting (a Draft has nobody to wait for). */
export function useEquipmentPlanApprovalRoute(planId: string | undefined, enabled: boolean) {
  return useOrgQuery([EQUIPMENT_PLAN_QUERY_ROOT, 'route', planId], () => repo.route(planId as string), { enabled: Boolean(planId) && enabled });
}

/**
 * A save waits for the reads the next step shows (`waitFor`, by key name); the rest of the plan family refreshes on
 * its own. A key is `[root, orgId, name, ...]`.
 */
function refreshPlans(qc: QueryClient, orgId: string | undefined, waitFor: readonly string[]) {
  const waited = (query: Query) => waitFor.includes(String(query.queryKey[2]));
  void qc.invalidateQueries({ queryKey: [EQUIPMENT_PLAN_QUERY_ROOT, orgId], predicate: (query) => !waited(query) });
  return qc.invalidateQueries({ queryKey: [EQUIPMENT_PLAN_QUERY_ROOT, orgId], predicate: waited });
}

export function usePlanSettingsMutations() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  const refreshSettings = () => refreshPlans(qc, orgId, ['settings']);
  const refreshCategories = () => refreshPlans(qc, orgId, ['categories']);
  return {
    setSettings: useMutation({ mutationFn: (s: PlanSettings) => repo.setSettings(s), onSuccess: refreshSettings }),
    upsertCategory: useMutation({ mutationFn: (i: PlanCategoryInput) => repo.upsertCategory(i), onSuccess: refreshCategories }),
    setCategoryActive: useMutation({ mutationFn: (a: { id: string; active: boolean }) => repo.setCategoryActive(a.id, a.active), onSuccess: refreshCategories }),
  };
}

/** Plan writes. Approving creates purchases, so the purchase lists refresh too. */
export function usePlanMutations() {
  const qc = useQueryClient();
  const orgId = useOrgId();
  const refresh = () => refreshPlans(qc, orgId, ['month']);
  return {
    save: useMutation({ mutationFn: (i: Parameters<typeof repo.save>[0]) => repo.save(i), onSuccess: refresh }),
    submit: useMutation({ mutationFn: (id: string) => repo.submit(id), onSuccess: refresh }),
    reopen: useMutation({ mutationFn: (id: string) => repo.reopen(id), onSuccess: refresh }),
    reject: useMutation({ mutationFn: (a: { id: string; reason: string }) => repo.reject(a.id, a.reason), onSuccess: refresh }),
    approve: useMutation({
      mutationFn: (id: string) => repo.approve(id),
      onSuccess: () => Promise.all([refresh(), qc.invalidateQueries({ queryKey: ['procurements'] })]),
    }),
  };
}
