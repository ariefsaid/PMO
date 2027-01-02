import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repositories } from '@/src/lib/repositories';
import { useOrgId } from '@/src/hooks/useOrgId';
import { equipmentAllocationsQuery, equipmentAssetPagesQuery, equipmentAssetQuery, equipmentCostingQuery, equipmentUsageTotalsQuery } from '@/src/lib/routeQueries/equipmentReads';
import { monthEnd, monthStart } from '@/src/lib/reports/months';
import type { CostingDraft, UsageInput, UsageStatus } from '@/src/lib/db/equipment';

/**
 * Equipment usage and allocation (#1519 S5) over the repository seam (ADR-0017). Keys carry org_id (tenant scope).
 *
 * Every write invalidates every equipment read AND `project-finances` — a logged hour, an approval or a costing setting
 * moves what a project's actuals say (OQ-3), and the two screens sit side by side. `useProjectFinances` exports no root
 * constant, so the literal first key segment is the prefix we invalidate.
 */
export const EQUIPMENT_QUERY_ROOTS = ['equipment-assets', 'equipment-usage', 'equipment-usage-totals', 'equipment-costing',
  'equipment-allocations', 'equipment-register', 'equipment-maintenance', 'equipment-pickers', 'equipment-pending',
  'equipment-asset-matches', 'equipment-work-order'] as const;
const PROJECT_FINANCES_ROOT = 'project-finances';

/** A totals/allocations read names an asset OR a project: the RPCs require one and refuse a bare range (22023). */
const namesOne = (q: { assetId?: string; projectId?: string }): boolean => Boolean(q.assetId || q.projectId);

/** The register screen pages through every asset instead of treating its 200-row sentinel as the whole list.
 *  Every screen that names an asset reads through this page chain, so nothing stops silently at the first page.
 *  `withTotal`: the screens that print the count (the register and the equipment home). When the first page holds every asset
 *  the count is its row count; only a register past one page asks the server for it. */
export function useEquipmentAssetPages({ withTotal = false, enabled = true }: { withTotal?: boolean; enabled?: boolean } = {}) {
  const orgId = useOrgId();
  const pages = useInfiniteQuery({
    ...equipmentAssetPagesQuery(orgId),
    getNextPageParam: (lastPage, pages) => lastPage.truncated
      ? pages.reduce((loaded, page) => loaded + page.rows.length, 0)
      : undefined,
    enabled: Boolean(orgId) && enabled,
  });
  const count = useQuery({
    queryKey: ['equipment-assets', orgId, 'count'],
    queryFn: async () => {
      try {
        return await repositories.equipment.countAssets();
      } catch {
        return undefined;
      }
    },
    enabled: Boolean(orgId) && withTotal && pages.data?.pages[0]?.truncated === true,
  });
  const whole = pages.data?.pages[0]?.truncated === false ? pages.data.pages[0].rows.length : undefined;
  return { ...pages, total: withTotal ? whole ?? count.data : undefined };
}

export function useEquipmentUsage(range: { from: string; to: string; assetId?: string; projectId?: string; status?: UsageStatus }, options?: { enabled?: boolean }) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['equipment-usage', orgId, range],
    queryFn: () => repositories.equipment.listUsage(range),
    enabled: Boolean(orgId && range.from && range.to) && (options?.enabled ?? true),
  });
}
export function useEquipmentUsageTotals(q: { projectId?: string; assetId?: string; from: string; to: string }) {
  const orgId = useOrgId();
  return useQuery({
    ...equipmentUsageTotalsQuery(orgId, q),
    enabled: Boolean(orgId && q.from && q.to) && namesOne(q),
  });
}
/** One machine by id (#3757), live only: an archived or unreadable machine comes back null. */
export function useEquipmentAsset(id: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    ...equipmentAssetQuery(orgId, id),
    enabled: Boolean(orgId && id),
  });
}
export function useEquipmentCosting(includeHistory = false, assetId?: string) {
  const orgId = useOrgId();
  return useQuery({
    ...equipmentCostingQuery(orgId, includeHistory, assetId),
    enabled: Boolean(orgId),
  });
}
export function useEquipmentAllocations(q: { assetId?: string; projectId?: string; from: string; to: string }) {
  const orgId = useOrgId();
  return useQuery({
    ...equipmentAllocationsQuery(orgId, q),
    enabled: Boolean(orgId && q.from && q.to) && namesOne(q),
  });
}


/** Every write refreshes every equipment read plus the project's finances: one set of facts on screens that sit side by side. */
function useEquipmentMutation<A, R>(fn: (a: A) => Promise<R>, opts: { roots?: readonly string[]; deferInvalidate?: boolean } = {}) {
  const qc = useQueryClient();
  const roots = opts.roots ?? EQUIPMENT_QUERY_ROOTS;
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      if (opts.deferInvalidate) return;
      for (const root of [...roots, PROJECT_FINANCES_ROOT]) void qc.invalidateQueries({ queryKey: [root] });
    },
  });
}

/** A logged hour moves the usage reads, the allocations and the project's finances; it cannot change the asset list or costing. */
const USAGE_QUERY_ROOTS = ['equipment-usage', 'equipment-usage-totals', 'equipment-allocations'] as const;

/** The one refresh after a bulk run whose per-item mutations deferred theirs (`deferInvalidate`). */
export function useInvalidateUsage() {
  const qc = useQueryClient();
  return () => { for (const root of [...USAGE_QUERY_ROOTS, PROJECT_FINANCES_ROOT]) void qc.invalidateQueries({ queryKey: [root] }); };
}

export const useCreateAsset = () =>
  useEquipmentMutation((input: { code: string; name: string; default_unit: 'hours' | 'days' }) => repositories.equipment.createAsset(input));
/** A rented machine and its first rental period in one transaction (`create_rented_equipment_asset`, 1050). */
export const useCreateRentedAsset = () =>
  useEquipmentMutation((input: Parameters<typeof repositories.equipmentAvailability.createRentedAsset>[0]) => repositories.equipmentAvailability.createRentedAsset(input));
export const useUpdateAsset = () =>
  useEquipmentMutation((a: { id: string; patch: Parameters<typeof repositories.equipment.updateAsset>[1] }) => repositories.equipment.updateAsset(a.id, a.patch));
export const useDeleteAsset = () => useEquipmentMutation((id: string) => repositories.equipment.deleteAsset(id));
/** The machines one work order carries (#3097); a unit's client facts ride the same read. */
export function useWorkOrderEquipment(workOrderId: string | undefined) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['equipment-work-order', orgId, workOrderId],
    queryFn: () => repositories.equipment.listWorkOrderEquipment(workOrderId as string),
    enabled: Boolean(orgId && workOrderId),
  });
}
export const useAssignEquipmentToWorkOrder = () =>
  useEquipmentMutation((input: { work_order_id: string; asset_id: string }) => repositories.equipment.assignEquipmentToWorkOrder(input));
export const useUnassignEquipmentFromWorkOrder = () =>
  useEquipmentMutation((id: string) => repositories.equipment.unassignEquipmentFromWorkOrder(id));
export const useSaveUsage = () => useEquipmentMutation((input: UsageInput) => repositories.equipment.saveUsage(input), { roots: USAGE_QUERY_ROOTS });
export const useTransitionUsage = (opts: { deferInvalidate?: boolean } = {}) =>
  useEquipmentMutation((a: { id: string; to: UsageStatus; notes?: string }) => repositories.equipment.transitionUsage(a.id, a.to, a.notes),
    { roots: USAGE_QUERY_ROOTS, deferInvalidate: opts.deferInvalidate });
export const useApproveWeek = () =>
  useEquipmentMutation((a: { assetId: string; weekStart: string }) => repositories.equipment.approveWeek(a.assetId, a.weekStart));
export const useArchiveUsage = () => useEquipmentMutation((id: string) => repositories.equipment.archiveUsage(id), { roots: USAGE_QUERY_ROOTS });
export const useSaveCosting = () => useEquipmentMutation((draft: CostingDraft) => repositories.equipment.saveCosting(draft));
export const useEndCosting = () =>
  useEquipmentMutation((a: { settingKey: string; effectiveTo: string; expectedVersion: number }) =>
    repositories.equipment.endCosting(a.settingKey, a.effectiveTo, a.expectedVersion));
/** Preview is a READ the screen fires on demand; kept in a mutation so nothing is cached or invalidated (the DB computes it). */
export const usePreviewCosting = () =>
  useMutation({ mutationFn: (draft: CostingDraft) => repositories.equipment.previewCosting(draft) });

/** The home projects of one machine, newest start first. */
export function useAssetHomeProjects(assetId: string) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['equipment-home-project', orgId, assetId],
    queryFn: () => repositories.equipment.listHomeProjects(assetId),
    enabled: Boolean(orgId && assetId),
  });
}
/** The monthly costs of one owned machine, newest start first. */
export function useAssetMonthlyCosts(assetId: string) {
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['equipment-monthly-cost', orgId, assetId],
    queryFn: () => repositories.equipment.listMonthlyCosts(assetId),
    enabled: Boolean(orgId && assetId),
  });
}
const HOME_PROJECT_ROOTS = ['equipment-home-project', 'daily-profit'] as const;
export const useSaveAssetHomeProject = () =>
  useEquipmentMutation((input: Parameters<typeof repositories.equipment.saveHomeProject>[0]) => repositories.equipment.saveHomeProject(input), { roots: HOME_PROJECT_ROOTS });
export const useCancelAssetHomeProject = () =>
  useEquipmentMutation((id: string) => repositories.equipment.cancelHomeProject(id), { roots: HOME_PROJECT_ROOTS });
export const useSaveAssetMonthlyCost = () =>
  useEquipmentMutation((input: Parameters<typeof repositories.equipment.saveMonthlyCost>[0]) => repositories.equipment.saveMonthlyCost(input),
    { roots: ['equipment-monthly-cost', 'daily-profit'] });
/** The machines no daily cost counts in the month of `today`, the period the left-out list opens with. It sits under the daily profit key, so a new home project counts again. */
export function useMachinesLeftOut(today: string, enabled: boolean) {
  const from = monthStart(today);
  const to = monthEnd(from);
  const orgId = useOrgId();
  return useQuery({
    queryKey: ['daily-profit', orgId, 'left-out-machines', from, to],
    queryFn: () => repositories.equipment.leftOut(from, to),
    enabled: enabled && Boolean(orgId),
  });
}
